"""
Regression smoke test after modular refactor (models.py + email_templates.py extracted).

Tests exactly the 8 cases from the review request against the public preview URL.
"""
import os
import sys
import time
import json
import uuid
import requests
from datetime import datetime, timedelta, timezone

BASE = "https://wait-status-live.preview.emergentagent.com/api"

results = []
def log(ok, name, detail=""):
    tag = "PASS" if ok else "FAIL"
    print(f"[{tag}] {name} {('- ' + detail) if detail else ''}")
    results.append((ok, name, detail))


def login(email, pw):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": pw}, timeout=30)
    return r


def auth_headers(token):
    return {"Authorization": f"Bearer {token}"}


def main():
    # 1) Admin login
    r = login("admin@queuelive.com", "admin123")
    ok = r.status_code == 200 and "access_token" in r.json()
    log(ok, "1) admin login", f"status={r.status_code}")
    if not ok:
        print(r.text); sys.exit(1)
    admin_token = r.json()["access_token"]

    # 2) Doctor login
    r = login("doctor@queuelive.com", "doctor123")
    ok = r.status_code == 200 and "access_token" in r.json()
    log(ok, "2) doctor login", f"status={r.status_code}")
    if not ok: print(r.text); sys.exit(1)
    doctor_token = r.json()["access_token"]

    # 3) Demo customer login
    r = login("demo@queuelive.com", "demo123")
    ok = r.status_code == 200 and "access_token" in r.json()
    log(ok, "3) demo customer login", f"status={r.status_code}")
    if not ok: print(r.text); sys.exit(1)
    demo_token = r.json()["access_token"]
    demo_user = r.json()["user"]

    # 4) Register a new unique user and delete as admin
    rand_email = f"reg_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{BASE}/auth/register", json={
        "email": rand_email,
        "password": "regpass123",
        "name": "Regression Tester",
        "role": "customer",
    }, timeout=30)
    ok = r.status_code == 200
    user_obj = None
    if ok:
        body = r.json()
        user_obj = body.get("user")
        # Validate all User fields (RegisterIn/User imports intact)
        required_keys = {"user_id", "email", "name", "role", "created_at"}
        ok = user_obj is not None and required_keys.issubset(user_obj.keys()) and user_obj["email"] == rand_email
        log(ok, "4) register new user", f"user_id={user_obj.get('user_id') if user_obj else 'n/a'}, keys_ok={ok}")
    else:
        log(False, "4) register new user", f"status={r.status_code} body={r.text[:200]}")

    # Cleanup: delete the created user as admin
    if user_obj:
        uid = user_obj["user_id"]
        r = requests.delete(f"{BASE}/admin/users/{uid}", headers=auth_headers(admin_token), timeout=30)
        log(r.status_code == 200, f"4) cleanup DELETE user {uid}", f"status={r.status_code}")

    # 7) Get slots for a future date on svc_demo_clinic (check shape and confirm availability for step 5)
    # Try dates starting from tomorrow going forward
    chosen_date = None
    chosen_time = None
    slots_shape_ok = False
    for offset in range(1, 21):
        d = (datetime.now(timezone.utc) + timedelta(days=offset)).strftime("%Y-%m-%d")
        r = requests.get(f"{BASE}/services/svc_demo_clinic/slots?date={d}", timeout=30)
        if r.status_code != 200:
            continue
        js = r.json()
        # Shape validation (confirms Service model wired via models.py)
        shape_ok = all(k in js for k in ("date", "available", "slots")) and js.get("date") == d
        if not js.get("available"):
            continue
        slots = js.get("slots", [])
        # Check each slot has expected keys
        if slots and all({"time", "available", "blocked", "booked", "capacity"}.issubset(s.keys()) for s in slots):
            # find 10:00 if open, else first available
            target = next((s for s in slots if s["time"] == "10:00" and s["available"]), None)
            if not target:
                target = next((s for s in slots if s["available"]), None)
            if target:
                chosen_date = d
                chosen_time = target["time"]
                slots_shape_ok = shape_ok
                break

    if chosen_date:
        log(slots_shape_ok, "7) GET /services/svc_demo_clinic/slots shape", f"date={chosen_date}, picked_time={chosen_time}")
    else:
        log(False, "7) GET slots - find available date", "no available slots in next 20 days")
        sys.exit(1)

    # Mark time for log scraping later (for step 6)
    pre_book_ts = datetime.now(timezone.utc)

    # 5) Customer books appointment for future date+time
    body = {
        "service_id": "svc_demo_clinic",
        "scheduled_date": chosen_date,
        "scheduled_time": chosen_time,
    }
    r = requests.post(f"{BASE}/appointments", json=body, headers=auth_headers(demo_token), timeout=30)
    ok = r.status_code == 200
    appt_id = None
    if ok:
        ap = r.json()
        required = {"appointment_id", "service_id", "user_id", "user_name", "status",
                    "position", "queue_number", "scheduled_date", "scheduled_time", "booked_at"}
        ok = required.issubset(ap.keys()) and ap.get("scheduled_date") == chosen_date and ap.get("scheduled_time") == chosen_time
        appt_id = ap.get("appointment_id")
        log(ok, "5) POST /appointments shape", f"appt_id={appt_id} status={ap.get('status')} token={ap.get('queue_number')}")
    else:
        log(False, "5) POST /appointments", f"status={r.status_code} body={r.text[:300]}")

    # 6) Check backend log for MOCK EMAIL after the booking
    # Look at supervisor backend logs
    import subprocess
    try:
        out = subprocess.run(
            ["bash", "-lc", "tail -n 300 /var/log/supervisor/backend.*.log 2>/dev/null | grep -c '📧 \\[MOCK EMAIL\\]'"],
            capture_output=True, text=True, timeout=15
        )
        count_str = out.stdout.strip().split("\n")[-1] if out.stdout else "0"
        try:
            count = int(count_str)
        except Exception:
            count = 0
        log(count > 0, "6) MOCK EMAIL log entry present after booking", f"matches in last 300 lines = {count}")
    except Exception as e:
        log(False, "6) MOCK EMAIL log check", f"err={e}")

    # Cleanup: cancel/delete appointment from step 5
    if appt_id:
        r = requests.delete(f"{BASE}/appointments/{appt_id}", headers=auth_headers(demo_token), timeout=30)
        log(r.status_code == 200, f"5) cleanup DELETE appointment {appt_id}", f"status={r.status_code}")

    # 8) Walk-in as doctor
    body = {
        "name": "Walk-in Regression Tester",
        "phone": "+15550009999",
        "scheduled_date": chosen_date,
        "scheduled_time": chosen_time,
    }
    r = requests.post(f"{BASE}/services/svc_demo_clinic/walk-in", json=body, headers=auth_headers(doctor_token), timeout=30)
    ok = r.status_code == 200
    walk_id = None
    if ok:
        ap = r.json()
        required = {"appointment_id", "service_id", "user_id", "user_name", "status", "queue_number",
                    "scheduled_date", "scheduled_time", "booked_at"}
        ok = required.issubset(ap.keys()) and ap.get("scheduled_date") == chosen_date
        walk_id = ap.get("appointment_id")
        log(ok, "8) POST walk-in as doctor", f"appt_id={walk_id} status={ap.get('status')} name={ap.get('user_name')}")
    else:
        log(False, "8) POST walk-in as doctor", f"status={r.status_code} body={r.text[:300]}")

    # Cleanup walk-in
    if walk_id:
        r = requests.delete(f"{BASE}/appointments/{walk_id}", headers=auth_headers(doctor_token), timeout=30)
        log(r.status_code == 200, f"8) cleanup DELETE walk-in {walk_id}", f"status={r.status_code}")

    # Summary
    passed = sum(1 for ok, _, _ in results if ok)
    total = len(results)
    print("\n" + "=" * 60)
    print(f"SUMMARY: {passed}/{total} checks passed")
    print("=" * 60)
    for ok, name, detail in results:
        tag = "✅" if ok else "❌"
        print(f"  {tag} {name} {('- ' + detail) if detail else ''}")
    sys.exit(0 if passed == total else 1)


if __name__ == "__main__":
    main()
