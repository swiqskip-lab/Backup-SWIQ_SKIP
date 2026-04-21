"""
Backend test for the new 4-shift feature on /api/services/{id}/slots and /api/services/{id}/availability.

Scenarios:
1) Backward compatibility (no shifts configured -> one "Default" shift).
2) Configure 4 shifts (1 disabled) as staff.
3) Slots respect shifts.
4) Invalid/disabled-looking shift windows -> no shifts.
5) Restore single "Full day" shift and confirm customer can book; cleanup.
"""
import sys
from datetime import datetime, timedelta, timezone

import requests
from dotenv import dotenv_values

env = dotenv_values("/app/frontend/.env")
BASE = (env.get("EXPO_PUBLIC_BACKEND_URL") or env.get("REACT_APP_BACKEND_URL") or "").rstrip("/")
if not BASE:
    print("FATAL: no EXPO_PUBLIC_BACKEND_URL / REACT_APP_BACKEND_URL in /app/frontend/.env")
    sys.exit(1)
API = f"{BASE}/api"

STAFF_EMAIL = "doctor@queuelive.com"
STAFF_PW = "doctor123"
CUSTOMER_EMAIL = "demo@queuelive.com"
CUSTOMER_PW = "demo123"
SERVICE_ID = "svc_demo_clinic"

results = []


def record(name, ok, detail=""):
    results.append((name, ok, detail))
    icon = "PASS" if ok else "FAIL"
    print(f"[{icon}] {name}" + (f" -> {detail}" if detail else ""))


def login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    r.raise_for_status()
    return r.json()["access_token"]


def auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def pick_future_date():
    r = requests.get(f"{API}/services/{SERVICE_ID}", timeout=30)
    r.raise_for_status()
    unavail = set(r.json().get("unavailable_dates", []))
    base = datetime.now(timezone.utc).date()
    for i in range(2, 40):
        d = (base + timedelta(days=i)).isoformat()
        if d not in unavail:
            return d
    raise RuntimeError("No free future date in next 40 days")


def get_svc_raw():
    r = requests.get(f"{API}/services/{SERVICE_ID}", timeout=30)
    r.raise_for_status()
    return r.json()


def set_availability(staff_tok, body):
    return requests.post(
        f"{API}/services/{SERVICE_ID}/availability",
        headers=auth(staff_tok),
        json=body,
        timeout=30,
    )


def get_slots(date):
    r = requests.get(f"{API}/services/{SERVICE_ID}/slots", params={"date": date}, timeout=30)
    r.raise_for_status()
    return r.json()


def main():
    print(f"API base: {API}")
    staff_tok = login(STAFF_EMAIL, STAFF_PW)
    customer_tok = login(CUSTOMER_EMAIL, CUSTOMER_PW)
    print("Logged in staff + customer.")

    original = get_svc_raw()
    print(f"Original shifts = {original.get('shifts')}")
    print(f"Original slot_minutes = {original.get('slot_minutes')}")

    date = pick_future_date()
    print(f"Using future date: {date}")

    # ================= CASE 1 — Backward compatibility =================
    print("\n--- Case 1: Backward compatibility (no shifts) ---")
    r = set_availability(staff_tok, {"shifts": []})
    record("1.pre: clear shifts 200", r.status_code == 200, f"status={r.status_code}")

    slots_resp = get_slots(date)
    record("1.a response.available == True", slots_resp.get("available") is True,
           f"got {slots_resp.get('available')}")
    record("1.b response.slots non-empty", bool(slots_resp.get("slots")),
           f"len={len(slots_resp.get('slots') or [])}")
    shifts1 = slots_resp.get("shifts") or []
    record("1.c shifts length == 1", len(shifts1) == 1,
           f"len={len(shifts1)} value={shifts1}")

    required = {"time", "available", "blocked", "booked", "capacity", "shift"}
    first = (slots_resp.get("slots") or [{}])[0]
    missing = required - set(first.keys())
    record("1.d slot has required keys", not missing,
           f"first={first} missing={missing}")

    default_label_ok = all(s.get("shift") == "Default" for s in slots_resp.get("slots", []))
    record("1.e every slot.shift == 'Default'", default_label_ok,
           f"sample={[s.get('shift') for s in slots_resp.get('slots', [])[:3]]}")

    # ================= CASE 2 — Configure 4 shifts =================
    print("\n--- Case 2: Configure 4 shifts ---")
    body2 = {
        "shifts": [
            {"label": "Morning", "start": "09:00", "end": "11:00", "enabled": True},
            {"label": "Afternoon", "start": "14:00", "end": "16:00", "enabled": True},
            {"label": "Evening", "start": "18:00", "end": "20:00", "enabled": False},
            {"label": "Night", "start": "21:00", "end": "23:00", "enabled": True},
        ],
        "slot_minutes": 30,
    }
    r = set_availability(staff_tok, body2)
    record("2 POST /availability returns 200", r.status_code == 200,
           f"status={r.status_code} body={r.text[:300]}")

    # ================= CASE 3 — Slots respect shifts =================
    print("\n--- Case 3: Slots respect shifts ---")
    slots_resp = get_slots(date)
    shifts3 = slots_resp.get("shifts") or []
    record("3.a shifts length == 3 (only enabled)", len(shifts3) == 3,
           f"len={len(shifts3)} labels={[s.get('label') for s in shifts3]}")

    slot_list = slots_resp.get("slots") or []
    times = [s["time"] for s in slot_list]
    exp_morning = ["09:00", "09:30", "10:00", "10:30"]
    exp_afternoon = ["14:00", "14:30", "15:00", "15:30"]
    exp_night = ["21:00", "21:30", "22:00", "22:30"]
    exp_all = exp_morning + exp_afternoon + exp_night

    record("3.b exactly 12 slots", len(slot_list) == 12, f"got {len(slot_list)}: {times}")
    record("3.c slot times match expected", times == exp_all,
           f"got={times} expected={exp_all}")
    evening_leak = any(t in ("18:00", "18:30", "19:00", "19:30") for t in times)
    record("3.d no evening slots", not evening_leak, f"times={times}")
    record("3.e no 11:00 slot (end exclusive)", "11:00" not in times)
    record("3.e2 no 16:00/23:00 (end exclusive)",
           "16:00" not in times and "23:00" not in times)

    label_map = {}
    for t in exp_morning:
        label_map[t] = "Morning"
    for t in exp_afternoon:
        label_map[t] = "Afternoon"
    for t in exp_night:
        label_map[t] = "Night"
    bad_labels = [(s["time"], s.get("shift")) for s in slot_list
                  if s.get("shift") != label_map.get(s["time"])]
    record("3.f each slot.shift matches Morning/Afternoon/Night",
           not bad_labels, f"mismatches={bad_labels}")

    # ================= CASE 4 — Bad window =================
    print("\n--- Case 4: Bad shift window (end < start) ---")
    body4 = {"shifts": [{"label": "Bad", "start": "10:00", "end": "09:00", "enabled": True}]}
    r = set_availability(staff_tok, body4)
    record("4.pre POST /availability 200", r.status_code == 200,
           f"status={r.status_code} body={r.text[:300]}")

    slots_resp = get_slots(date)
    shifts4 = slots_resp.get("shifts") or []
    record("4.a shifts length == 0", len(shifts4) == 0, f"shifts={shifts4}")
    record("4.b available == False", slots_resp.get("available") is False,
           f"available={slots_resp.get('available')}")
    record("4.c reason == 'No shifts configured for this date'",
           slots_resp.get("reason") == "No shifts configured for this date",
           f"reason={slots_resp.get('reason')}")

    # ================= CASE 5 — Full day + customer books 10:00 =================
    print("\n--- Case 5: Restore Full day + customer booking ---")
    body5 = {
        "shifts": [{"label": "Full day", "start": "09:00", "end": "17:00", "enabled": True}],
        "slot_minutes": 15,
    }
    r = set_availability(staff_tok, body5)
    record("5.pre POST /availability 200", r.status_code == 200,
           f"status={r.status_code} body={r.text[:300]}")

    slots_resp = get_slots(date)
    slot_list = slots_resp.get("slots") or []
    record("5.a slots contain 10:00", any(s["time"] == "10:00" for s in slot_list),
           f"first5={[s['time'] for s in slot_list[:5]]}")
    record("5.b every slot.shift == 'Full day'",
           all(s.get("shift") == "Full day" for s in slot_list),
           f"sample={[s.get('shift') for s in slot_list[:3]]}")

    created_id = None
    try:
        rr = requests.post(
            f"{API}/appointments",
            headers=auth(customer_tok),
            json={"service_id": SERVICE_ID, "scheduled_date": date, "scheduled_time": "10:00"},
            timeout=30,
        )
        ok = rr.status_code == 200
        record("5.c customer POST /appointments 200", ok,
               f"status={rr.status_code} body={rr.text[:300]}")
        if ok:
            data = rr.json()
            created_id = data.get("id") or data.get("appointment_id")
            record("5.d appointment persisted with correct slot",
                   data.get("scheduled_date") == date and data.get("scheduled_time") == "10:00",
                   f"date={data.get('scheduled_date')} time={data.get('scheduled_time')}")
    finally:
        if created_id:
            rc = requests.post(
                f"{API}/appointments/{created_id}/cancel",
                headers=auth(customer_tok),
                timeout=30,
            )
            if rc.status_code != 200:
                rc = requests.delete(
                    f"{API}/appointments/{created_id}",
                    headers=auth(customer_tok),
                    timeout=30,
                )
            record("5.e cleanup: cancel/delete appointment",
                   rc.status_code in (200, 204), f"status={rc.status_code}")

    # ================= Final state check =================
    final_svc = get_svc_raw()
    final_shifts = final_svc.get("shifts", []) or []
    ok_final = (
        len(final_shifts) == 1
        and final_shifts[0].get("label") == "Full day"
        and final_shifts[0].get("start") == "09:00"
        and final_shifts[0].get("end") == "17:00"
        and final_shifts[0].get("enabled", True) is True
        and final_svc.get("slot_minutes") == 15
    )
    record("final state is 'Full day' 09:00-17:00 slot_minutes=15", ok_final,
           f"shifts={final_shifts} slot_minutes={final_svc.get('slot_minutes')}")

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\n=== {passed}/{total} passed ===")
    for name, ok, detail in results:
        if not ok:
            print(f"  FAIL: {name} :: {detail}")
    sys.exit(0 if passed == total else 1)


if __name__ == "__main__":
    main()
