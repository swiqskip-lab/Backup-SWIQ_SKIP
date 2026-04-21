"""
Backend test for:
1) staff_role + assistant restriction on POST /services/{id}/availability
2) Per-shift slot_minutes generation in GET /services/{id}/slots
"""
import requests
import sys
from datetime import datetime, timedelta, timezone

BASE = "https://wait-status-live.preview.emergentagent.com/api"

ADMIN = {"email": "admin@queuelive.com", "password": "admin123"}
OWNER = {"email": "doctor@queuelive.com", "password": "doctor123"}
CUSTOMER = {"email": "demo@queuelive.com", "password": "demo123"}
SERVICE_ID = "svc_demo_clinic"

results = []

def log(tag, ok, msg=""):
    mark = "PASS" if ok else "FAIL"
    results.append((tag, ok, msg))
    print(f"[{mark}] {tag} {msg}")

def login(creds):
    r = requests.post(f"{BASE}/auth/login", json=creds, timeout=30)
    assert r.status_code == 200, f"login failed {creds['email']}: {r.status_code} {r.text}"
    return r.json()["access_token"]

def auth(tok):
    return {"Authorization": f"Bearer {tok}"}

def main():
    admin_tok = login(ADMIN)
    owner_tok = login(OWNER)
    cust_tok = login(CUSTOMER)

    # Pre-cleanup nurse if a previous run left it
    r = requests.get(f"{BASE}/admin/users", params={"q": "nurse@queuelive.com"},
                     headers=auth(admin_tok), timeout=30)
    if r.status_code == 200:
        for u in r.json():
            if u.get("email") == "nurse@queuelive.com":
                requests.delete(f"{BASE}/admin/users/{u['user_id']}",
                                headers=auth(admin_tok), timeout=30)

    # (1a) Admin creates assistant nurse
    body = {
        "email": "nurse@queuelive.com",
        "password": "nurse123",
        "name": "Nurse Test",
        "role": "staff",
        "service_id": SERVICE_ID,
        "staff_role": "assistant",
    }
    r = requests.post(f"{BASE}/admin/users", json=body, headers=auth(admin_tok), timeout=30)
    ok = r.status_code == 200
    log("1a admin creates assistant nurse", ok, f"status={r.status_code} body={r.text[:200]}")
    if not ok:
        return
    nurse_doc = r.json()
    nurse_id = nurse_doc["user_id"]
    log("1a nurse doc has staff_role=assistant + service_id linked",
        nurse_doc.get("staff_role") == "assistant"
        and nurse_doc.get("role") == "staff"
        and nurse_doc.get("service_id") == SERVICE_ID,
        f"doc={nurse_doc}")

    # (1b) Login as nurse
    try:
        nurse_tok = login({"email": "nurse@queuelive.com", "password": "nurse123"})
        log("1b nurse login succeeds", True)
    except Exception as e:
        log("1b nurse login succeeds", False, str(e))
        requests.delete(f"{BASE}/admin/users/{nurse_id}", headers=auth(admin_tok), timeout=30)
        return

    # (1c) assistant nurse tries to PATCH availability -> 403 owner-only
    r = requests.post(f"{BASE}/services/{SERVICE_ID}/availability",
                      json={"name": "Hack"}, headers=auth(nurse_tok), timeout=30)
    detail = ""
    try:
        detail = r.json().get("detail", "")
    except Exception:
        detail = r.text
    log("1c assistant blocked 403 w/ owner-only message",
        r.status_code == 403 and "owner" in detail.lower(),
        f"status={r.status_code} detail={detail!r}")

    # (1d) owner PATCH with name
    r = requests.post(f"{BASE}/services/{SERVICE_ID}/availability",
                      json={"name": "Dr. Smith Clinic"}, headers=auth(owner_tok), timeout=30)
    log("1d owner PATCH name returns 200", r.status_code == 200,
        f"status={r.status_code}")

    # (1e) admin PATCH nurse staff_role=owner
    r = requests.patch(f"{BASE}/admin/users/{nurse_id}",
                       json={"staff_role": "owner"}, headers=auth(admin_tok), timeout=30)
    promoted_ok = r.status_code == 200 and r.json().get("staff_role") == "owner"
    log("1e admin promotes nurse to owner (200)", promoted_ok,
        f"status={r.status_code} body={r.text[:200]}")

    # nurse token still valid (JWT just encodes sub, server re-reads DB user on each req)
    r = requests.post(f"{BASE}/services/{SERVICE_ID}/availability",
                      json={"name": "Nurse Edit"}, headers=auth(nurse_tok), timeout=30)
    log("1e promoted nurse can now PATCH availability (200)",
        r.status_code == 200, f"status={r.status_code} body={r.text[:200]}")

    # (1f) admin deletes nurse
    r = requests.delete(f"{BASE}/admin/users/{nurse_id}", headers=auth(admin_tok), timeout=30)
    log("1f admin deletes nurse (200)", r.status_code == 200,
        f"status={r.status_code}")

    # ===== 2. Per-shift slot_minutes =====
    payload = {
        "shifts": [
            {"label": "Morning", "start": "09:00", "end": "10:00", "enabled": True, "slot_minutes": 15},
            {"label": "Afternoon", "start": "14:00", "end": "15:00", "enabled": True, "slot_minutes": 30},
        ],
        "slot_minutes": 60,
    }
    r = requests.post(f"{BASE}/services/{SERVICE_ID}/availability",
                      json=payload, headers=auth(owner_tok), timeout=30)
    log("2 POST per-shift availability 200",
        r.status_code == 200, f"status={r.status_code} body={r.text[:200]}")

    svc = r.json() if r.status_code == 200 else requests.get(
        f"{BASE}/services/{SERVICE_ID}", timeout=30).json()
    unavailable = set(svc.get("unavailable_dates", []))
    today = datetime.now(timezone.utc).date()
    pick_date = None
    for i in range(1, 30):
        d = (today + timedelta(days=i)).strftime("%Y-%m-%d")
        if d not in unavailable:
            pick_date = d
            break
    assert pick_date

    r = requests.get(f"{BASE}/services/{SERVICE_ID}/slots",
                     params={"date": pick_date}, headers=auth(cust_tok), timeout=30)
    log(f"2 GET /slots date={pick_date} 200",
        r.status_code == 200, f"status={r.status_code}")
    data = r.json()
    shifts_resp = data.get("shifts", [])
    slots = data.get("slots", [])
    slot_times = [s["time"] for s in slots]

    morning_expected = ["09:00", "09:15", "09:30", "09:45"]
    afternoon_expected = ["14:00", "14:30"]

    m_times = [s["time"] for s in slots if s.get("shift") == "Morning"]
    a_times = [s["time"] for s in slots if s.get("shift") == "Afternoon"]

    log("2 Morning slots == [09:00,09:15,09:30,09:45]",
        m_times == morning_expected, f"got={m_times}")
    log("2 Afternoon slots == [14:00,14:30]",
        a_times == afternoon_expected, f"got={a_times}")

    expected_union = morning_expected + afternoon_expected
    log("2 No fallback 60m slots — slot_times == union(15m,30m) chronological",
        slot_times == expected_union, f"all_times={slot_times}")

    by_label = {s.get("label"): s for s in shifts_resp}
    log("2 shifts[Morning].slot_minutes == 15",
        by_label.get("Morning", {}).get("slot_minutes") == 15,
        f"morning={by_label.get('Morning')}")
    log("2 shifts[Afternoon].slot_minutes == 30",
        by_label.get("Afternoon", {}).get("slot_minutes") == 30,
        f"afternoon={by_label.get('Afternoon')}")

    # Restore defaults
    restore = {
        "shifts": [{"label": "Full day", "start": "09:00", "end": "17:00", "enabled": True}],
        "slot_minutes": 15,
        "name": "City Health Clinic",
    }
    r = requests.post(f"{BASE}/services/{SERVICE_ID}/availability",
                      json=restore, headers=auth(owner_tok), timeout=30)
    log("Restore defaults (Full day 09-17, slot_minutes=15)",
        r.status_code == 200, f"status={r.status_code}")

    print("\n=== SUMMARY ===")
    passes = sum(1 for _, ok, _ in results if ok)
    fails = sum(1 for _, ok, _ in results if not ok)
    print(f"{passes} passed, {fails} failed out of {len(results)}")
    for tag, ok, msg in results:
        if not ok:
            print(f"  FAIL: {tag} -- {msg}")
    sys.exit(0 if fails == 0 else 1)

if __name__ == "__main__":
    main()
