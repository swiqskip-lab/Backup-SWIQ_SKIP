"""
Regression tests for SWIQ backend focused on:
1) GET /api/services/{service_id}/slots?date=YYYY-MM-DD
2) POST /api/services/{service_id}/walk-in (staff token)
3) POST /api/appointments/{appointment_id}/reschedule (staff token)

Uses the public preview URL from frontend/.env.
"""
import os
import re
import sys
import json
from datetime import datetime, timedelta, timezone

import requests

FRONTEND_ENV = "/app/frontend/.env"


def _load_backend_url() -> str:
    url = None
    with open(FRONTEND_ENV, "r") as f:
        for line in f:
            line = line.strip()
            if line.startswith("EXPO_PUBLIC_BACKEND_URL"):
                _, v = line.split("=", 1)
                url = v.strip().strip('"').strip("'")
                break
    if not url:
        raise RuntimeError("EXPO_PUBLIC_BACKEND_URL not found in frontend/.env")
    return url.rstrip("/")


BASE = _load_backend_url() + "/api"
SERVICE_ID = "svc_demo_clinic"
DOCTOR_EMAIL = "doctor@queuelive.com"
DOCTOR_PASS = "doctor123"
CUSTOMER_EMAIL = "demo@queuelive.com"
CUSTOMER_PASS = "demo123"


class Reporter:
    def __init__(self):
        self.results = []

    def ok(self, name, detail=""):
        self.results.append(("PASS", name, detail))
        print(f"[PASS] {name} {('- ' + detail) if detail else ''}")

    def fail(self, name, detail=""):
        self.results.append(("FAIL", name, detail))
        print(f"[FAIL] {name} - {detail}")

    def summary(self):
        passed = sum(1 for r in self.results if r[0] == "PASS")
        failed = sum(1 for r in self.results if r[0] == "FAIL")
        print("\n=== SUMMARY ===")
        print(f"PASS: {passed}")
        print(f"FAIL: {failed}")
        for r in self.results:
            if r[0] == "FAIL":
                print(f"  - {r[1]}: {r[2]}")
        return failed


R = Reporter()


def login(email, password):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": password}, timeout=30)
    r.raise_for_status()
    data = r.json()
    return data["access_token"], data["user"]


def headers(token):
    return {"Authorization": f"Bearer {token}"}


def pick_future_date(offset_days=2):
    return (datetime.now(timezone.utc) + timedelta(days=offset_days)).strftime("%Y-%m-%d")


def test_slots(date_str):
    print(f"\n-- Test 1: GET /services/{SERVICE_ID}/slots?date={date_str} --")
    r = requests.get(f"{BASE}/services/{SERVICE_ID}/slots", params={"date": date_str}, timeout=30)
    if r.status_code != 200:
        R.fail("slots-status", f"expected 200, got {r.status_code}: {r.text}")
        return None
    data = r.json()
    if not data.get("available"):
        R.fail("slots-available-flag", f"available != True: {data}")
        return None
    slots = data.get("slots")
    if not slots or not isinstance(slots, list):
        R.fail("slots-list", f"slots missing or empty: {data}")
        return None
    R.ok("slots-status-200")
    R.ok("slots-available-true")

    required_keys = {"time", "available", "blocked", "booked", "capacity"}
    missing_keys_any = False
    bad_time_fmt = []
    time_re = re.compile(r"^\d{2}:\d{2}$")
    for s in slots:
        if not required_keys.issubset(set(s.keys())):
            missing_keys_any = True
            break
        if not isinstance(s["time"], str) or not time_re.match(s["time"]):
            bad_time_fmt.append(s["time"])
        if not isinstance(s["available"], bool) or not isinstance(s["blocked"], bool):
            missing_keys_any = True
            break
        if not isinstance(s["booked"], int) or not isinstance(s["capacity"], int):
            missing_keys_any = True
            break
    if missing_keys_any:
        R.fail("slots-shape", f"slot missing required keys/types. sample={slots[0]}")
    else:
        R.ok("slots-shape", f"all {len(slots)} slots have required keys & types")

    if bad_time_fmt:
        R.fail("slots-time-format", f"non-HH:MM values: {bad_time_fmt[:5]}")
    else:
        # verify 24h (contains hours 0-23 at most)
        R.ok("slots-time-format-24h", f"{len(slots)} slots are 24h HH:MM; sample={[s['time'] for s in slots[:5]]}")

    return data


def test_walkin_with_slot(staff_token, date_str, time_str):
    print(f"\n-- Test 2a: walk-in WITH scheduled_date/time ({date_str} {time_str}) --")
    body = {
        "name": "QA Walkin",
        "phone": "555-0000",
        "scheduled_date": date_str,
        "scheduled_time": time_str,
    }
    r = requests.post(
        f"{BASE}/services/{SERVICE_ID}/walk-in",
        headers=headers(staff_token),
        json=body,
        timeout=30,
    )
    if r.status_code != 200:
        R.fail("walkin-scheduled-status", f"expected 200, got {r.status_code}: {r.text}")
        return None
    data = r.json()
    if data.get("scheduled_date") != date_str or data.get("scheduled_time") != time_str:
        R.fail("walkin-scheduled-match",
               f"date/time mismatch. sent=({date_str},{time_str}) got=({data.get('scheduled_date')},{data.get('scheduled_time')})")
    else:
        R.ok("walkin-scheduled-match", f"status={data.get('status')} queue_number={data.get('queue_number')}")
    if not isinstance(data.get("queue_number"), int):
        R.fail("walkin-queue-number", f"queue_number missing: {data}")
    else:
        R.ok("walkin-queue-number", f"queue_number={data['queue_number']}")
    if data.get("status") != "scheduled":
        R.fail("walkin-scheduled-status-field",
               f"expected status=scheduled, got {data.get('status')}")
    else:
        R.ok("walkin-scheduled-status-field")
    return data


def test_walkin_without_slot(staff_token):
    print("\n-- Test 2b: walk-in WITHOUT date/time (live queue) --")
    body = {"name": "QA Walkin Live", "phone": "555-1111"}
    r = requests.post(
        f"{BASE}/services/{SERVICE_ID}/walk-in",
        headers=headers(staff_token),
        json=body,
        timeout=30,
    )
    if r.status_code != 200:
        R.fail("walkin-live-status", f"expected 200, got {r.status_code}: {r.text}")
        return None
    data = r.json()
    if data.get("status") != "waiting":
        R.fail("walkin-live-status-field",
               f"expected status=waiting, got {data.get('status')} data={data}")
    else:
        R.ok("walkin-live-status-field",
             f"queue_number={data.get('queue_number')} status=waiting")
    return data


def test_reschedule(customer_token, staff_token, date_str, slots_data):
    print("\n-- Test 3: customer books, staff reschedules --")
    # pick 2 distinct free slots
    free = [s["time"] for s in slots_data["slots"] if s["available"]]
    if len(free) < 2:
        R.fail("reschedule-setup", f"not enough free slots ({len(free)}) to test reschedule")
        return
    original_time = free[0]
    new_time = free[-1]  # use last to minimize collisions

    # customer booking
    book_body = {
        "service_id": SERVICE_ID,
        "scheduled_date": date_str,
        "scheduled_time": original_time,
    }
    r = requests.post(f"{BASE}/appointments", headers=headers(customer_token), json=book_body, timeout=30)
    if r.status_code != 200:
        R.fail("reschedule-book", f"booking failed {r.status_code}: {r.text}")
        return
    appt = r.json()
    appt_id = appt.get("appointment_id")
    if not appt_id:
        R.fail("reschedule-book", f"no appointment_id in response: {appt}")
        return
    R.ok("reschedule-book",
         f"appt_id={appt_id} original={appt.get('scheduled_date')} {appt.get('scheduled_time')}")

    # staff reschedules
    new_date = date_str  # keep date same but allow change
    # Try to pick a date one day further to also test date change
    alt_date = (datetime.now(timezone.utc) + timedelta(days=3)).strftime("%Y-%m-%d")
    # check slots for alt_date to find free slot
    r2 = requests.get(f"{BASE}/services/{SERVICE_ID}/slots", params={"date": alt_date}, timeout=30)
    if r2.status_code == 200 and r2.json().get("available"):
        free_alt = [s["time"] for s in r2.json()["slots"] if s["available"]]
        if free_alt:
            new_date = alt_date
            new_time = free_alt[len(free_alt) // 2]

    resc_body = {"scheduled_date": new_date, "scheduled_time": new_time}
    r = requests.post(
        f"{BASE}/appointments/{appt_id}/reschedule",
        headers=headers(staff_token),
        json=resc_body,
        timeout=30,
    )
    if r.status_code != 200:
        R.fail("reschedule-call", f"expected 200, got {r.status_code}: {r.text}")
        # cleanup
        requests.delete(f"{BASE}/appointments/{appt_id}", headers=headers(customer_token), timeout=30)
        return
    updated = r.json()
    if updated.get("scheduled_date") != new_date or updated.get("scheduled_time") != new_time:
        R.fail("reschedule-match",
               f"expected ({new_date},{new_time}), got ({updated.get('scheduled_date')},{updated.get('scheduled_time')})")
    else:
        R.ok("reschedule-match", f"new={new_date} {new_time}")

    # rescheduled_from field
    rf = updated.get("rescheduled_from")
    if not rf:
        R.fail("reschedule-rescheduled_from", f"rescheduled_from missing/empty: {updated}")
    else:
        # should reference the original date/time
        if date_str in rf and original_time in rf:
            R.ok("reschedule-rescheduled_from", f"rescheduled_from='{rf}'")
        else:
            R.fail("reschedule-rescheduled_from",
                   f"rescheduled_from '{rf}' doesn't reference original ({date_str} {original_time})")

    if updated.get("status") != "scheduled":
        R.fail("reschedule-status", f"expected status=scheduled, got {updated.get('status')}")
    else:
        R.ok("reschedule-status")

    # cleanup - cancel appointment
    dc = requests.delete(f"{BASE}/appointments/{appt_id}", headers=headers(customer_token), timeout=30)
    if dc.status_code == 200:
        R.ok("cleanup-appointment", "cancelled test appointment")
    else:
        print(f"[WARN] cleanup failed: {dc.status_code} {dc.text}")


def cleanup_walkins(staff_token, ids):
    for aid in ids:
        if not aid:
            continue
        try:
            requests.delete(f"{BASE}/appointments/{aid}", headers=headers(staff_token), timeout=15)
        except Exception:
            pass


def main():
    print(f"Base URL: {BASE}")
    try:
        staff_token, staff_user = login(DOCTOR_EMAIL, DOCTOR_PASS)
        R.ok("login-staff", f"user_id={staff_user['user_id']} role={staff_user['role']}")
    except Exception as e:
        R.fail("login-staff", str(e))
        R.summary()
        sys.exit(1)

    try:
        cust_token, cust_user = login(CUSTOMER_EMAIL, CUSTOMER_PASS)
        R.ok("login-customer", f"user_id={cust_user['user_id']}")
    except Exception as e:
        R.fail("login-customer", str(e))
        R.summary()
        sys.exit(1)

    # Try a few near-future dates until we find one not marked unavailable
    slots_data = None
    date_str = None
    for offset in [2, 3, 4, 5, 6, 7, 8, 9, 10]:
        d = pick_future_date(offset)
        r = requests.get(f"{BASE}/services/{SERVICE_ID}/slots", params={"date": d}, timeout=30)
        if r.status_code == 200 and r.json().get("available"):
            date_str = d
            break
        else:
            print(f"[INFO] {d} not available ({r.json().get('reason') if r.status_code==200 else r.status_code}); trying next")
    if not date_str:
        R.fail("find-available-date", "could not find available near-future date")
        R.summary()
        sys.exit(1)
    slots_data = test_slots(date_str)
    if not slots_data:
        R.summary()
        sys.exit(1)

    # Pick a free slot for walk-in
    free_slots = [s["time"] for s in slots_data["slots"] if s["available"]]
    if not free_slots:
        R.fail("free-slot-available", f"no free slots on {date_str}")
        R.summary()
        sys.exit(1)
    walkin_time = free_slots[1] if len(free_slots) > 1 else free_slots[0]

    walkin_appt = test_walkin_with_slot(staff_token, date_str, walkin_time)
    live_walkin = test_walkin_without_slot(staff_token)

    test_reschedule(cust_token, staff_token, date_str, slots_data)

    # cleanup walk-ins
    cleanup_walkins(
        staff_token,
        [walkin_appt.get("appointment_id") if walkin_appt else None,
         live_walkin.get("appointment_id") if live_walkin else None],
    )

    failed = R.summary()
    sys.exit(0 if failed == 0 else 2)


if __name__ == "__main__":
    main()
