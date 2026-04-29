"""Phase 3 Status-change Notifications Test
Tests provider status changes (running/paused/offline) create in-app
notifications for active customers."""
import sys
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import requests

BASE_URL = "https://wait-status-live.preview.emergentagent.com/api"
SERVICE_ID = "svc_demo_clinic"


def login(email: str, password: str) -> dict:
    r = requests.post(f"{BASE_URL}/auth/login", json={"email": email, "password": password}, timeout=15)
    assert r.status_code == 200, f"login {email} failed {r.status_code}: {r.text}"
    return r.json()


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def get_notifications(token: str) -> dict:
    r = requests.get(f"{BASE_URL}/notifications", headers=auth(token), timeout=15)
    assert r.status_code == 200, f"GET /notifications -> {r.status_code}: {r.text}"
    return r.json()


def set_status(staff_token: str, status: str) -> requests.Response:
    r = requests.post(
        f"{BASE_URL}/services/{SERVICE_ID}/status",
        headers=auth(staff_token),
        json={"status": status},
        timeout=15,
    )
    assert r.status_code == 200, f"set status={status} -> {r.status_code}: {r.text}"
    return r


def main():
    failures = []
    print("=" * 70)
    print("PHASE 3: Status-change notifications")
    print("=" * 70)

    # T0 setup
    print("\n[T0] Login customer + book future appointment + capture N0")
    cust = login("demo@queuelive.com", "demo123")
    cust_token = cust["access_token"]

    ist = ZoneInfo("Asia/Kolkata")
    target_date = (datetime.now(ist) + timedelta(days=7)).strftime("%Y-%m-%d")
    target_time = "10:00"
    print(f"  scheduling {SERVICE_ID} on {target_date} at {target_time}")

    doc = login("doctor@queuelive.com", "doctor123")
    doc_token = doc["access_token"]
    set_status(doc_token, "running")

    book_resp = requests.post(
        f"{BASE_URL}/appointments",
        headers=auth(cust_token),
        json={"service_id": SERVICE_ID, "scheduled_date": target_date, "scheduled_time": target_time},
        timeout=15,
    )
    if book_resp.status_code != 200:
        print(f"  [WARN] booking 10:00 failed: {book_resp.status_code} {book_resp.text}")
        for t_alt in ["11:00", "12:00", "10:15", "10:30", "10:45", "09:30", "13:00", "14:00"]:
            book_resp = requests.post(
                f"{BASE_URL}/appointments",
                headers=auth(cust_token),
                json={"service_id": SERVICE_ID, "scheduled_date": target_date, "scheduled_time": t_alt},
                timeout=15,
            )
            if book_resp.status_code == 200:
                target_time = t_alt
                break
            else:
                print(f"  [WARN] booking {t_alt} -> {book_resp.status_code}: {book_resp.text}")
    assert book_resp.status_code == 200, f"could not book future appt: {book_resp.text}"
    appt = book_resp.json()
    appt_id = appt["appointment_id"]
    print(f"  OK booked appointment_id={appt_id} status={appt['status']} at {target_time}")

    n0_resp = get_notifications(cust_token)
    N0 = len(n0_resp["notifications"])
    print(f"  N0 (initial customer notification count) = {N0}")

    # T1
    print("\n[T1] doctor sets status running (idempotent) then paused")
    set_status(doc_token, "running")
    time.sleep(0.5)
    # Snap before pause
    n_before_pause_resp = get_notifications(cust_token)
    n_before_pause = len(n_before_pause_resp["notifications"])
    set_status(doc_token, "paused")
    time.sleep(1.2)
    print(f"  status set to paused (count before pause: {n_before_pause})")

    # T2
    print("\n[T2] customer GET /notifications expects queue_paused")
    n2 = get_notifications(cust_token)
    notifs2 = n2["notifications"]
    print(f"  notification count: {n_before_pause} -> {len(notifs2)}")
    if len(notifs2) <= n_before_pause:
        failures.append(f"T2: notification count did not increase after pause ({n_before_pause} -> {len(notifs2)})")
    paused_match = [n for n in notifs2 if n.get("type") == "queue_paused" and "paused" in (n.get("title") or "").lower()]
    if not paused_match:
        failures.append("T2: no notification with type=queue_paused and title containing 'paused' found")
    else:
        print(f"  OK found queue_paused notification: title={paused_match[0]['title']!r}")

    # T3
    print("\n[T3] doctor sets status offline")
    count_before = len(notifs2)
    set_status(doc_token, "offline")
    time.sleep(1.2)
    n3 = get_notifications(cust_token)
    notifs3 = n3["notifications"]
    print(f"  notification count: {count_before} -> {len(notifs3)}")
    offline_match = [n for n in notifs3 if n.get("type") == "queue_offline"]
    if not offline_match:
        failures.append("T3: no notification with type=queue_offline found")
    else:
        print(f"  OK found queue_offline notification: title={offline_match[0]['title']!r}")
    if len(notifs3) <= count_before:
        failures.append(f"T3: notification count did not increase after offline ({count_before} -> {len(notifs3)})")

    # T4
    print("\n[T4] doctor sets status running")
    count_before = len(notifs3)
    set_status(doc_token, "running")
    time.sleep(1.2)
    n4 = get_notifications(cust_token)
    notifs4 = n4["notifications"]
    print(f"  notification count: {count_before} -> {len(notifs4)}")
    started_match = [n for n in notifs4 if n.get("type") == "queue_started"]
    if not started_match:
        failures.append("T4: no notification with type=queue_started found")
    else:
        print(f"  OK found queue_started notification: title={started_match[0]['title']!r}")
    if len(notifs4) <= count_before:
        failures.append(f"T4: notification count did not increase after resume ({count_before} -> {len(notifs4)})")

    # T5
    print("\n[T5] doctor sets status running again — should NOT create notification")
    count_before = len(notifs4)
    set_status(doc_token, "running")
    time.sleep(1.2)
    n5 = get_notifications(cust_token)
    notifs5 = n5["notifications"]
    print(f"  notification count: {count_before} -> {len(notifs5)}")
    if len(notifs5) != count_before:
        failures.append(f"T5: duplicate notification created when status didn't change ({count_before} -> {len(notifs5)})")
    else:
        print("  OK no duplicate notification created")

    # T6
    print("\n[T6] cleanup — cancel the appointment and verify logins")
    cancel_resp = requests.delete(
        f"{BASE_URL}/appointments/{appt_id}",
        headers=auth(cust_token),
        timeout=15,
    )
    print(f"  DELETE appointment -> {cancel_resp.status_code}")
    if cancel_resp.status_code != 200:
        failures.append(f"T6: cancel returned {cancel_resp.status_code}: {cancel_resp.text}")

    for email, pw in [("admin@queuelive.com", "admin123"), ("doctor@queuelive.com", "doctor123"), ("demo@queuelive.com", "demo123")]:
        try:
            login(email, pw)
            print(f"  OK login {email}")
        except AssertionError as e:
            failures.append(f"T6 login {email} failed: {e}")

    set_status(doc_token, "running")

    # Summary
    print("\n" + "=" * 70)
    if failures:
        print(f"FAIL ({len(failures)} issues):")
        for f in failures:
            print(f"  - {f}")
        sys.exit(1)
    else:
        print("ALL PHASE 3 STATUS-CHANGE NOTIFICATION TESTS PASSED")


if __name__ == "__main__":
    main()
