"""
Backend tests for new "manual offline vs system-locked closed" status semantics.
Reference: review request dated 2026-04-28.
"""

import os
import sys
import asyncio
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import requests
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

# Public preview backend URL (frontend/.env: EXPO_PUBLIC_BACKEND_URL)
BASE = "https://wait-status-live.preview.emergentagent.com"
API = BASE + "/api"
SERVICE_ID = "svc_demo_clinic"

# Mongo connection (backend/.env)
load_dotenv("/app/backend/.env")
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]

DOCTOR_EMAIL = "doctor@queuelive.com"
DOCTOR_PW = "doctor123"
DEMO_EMAIL = "demo@queuelive.com"
DEMO_PW = "demo123"
ADMIN_EMAIL = "admin@queuelive.com"
ADMIN_PW = "admin123"

results = []

def log(name, ok, detail=""):
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name}: {detail}")
    results.append((name, ok, detail))

def login(email, pw):
    r = requests.post(API + "/auth/login", json={"email": email, "password": pw}, timeout=30)
    if r.status_code != 200:
        raise RuntimeError(f"Login failed for {email}: {r.status_code} {r.text}")
    return r.json()["access_token"]

def hdrs(tok):
    return {"Authorization": "Bearer " + tok}

def set_status(doctor_tok, status):
    return requests.post(API + f"/services/{SERVICE_ID}/status",
                         json={"status": status},
                         headers=hdrs(doctor_tok),
                         timeout=30)

def book(customer_tok, scheduled_date=None, scheduled_time=None):
    body = {"service_id": SERVICE_ID}
    if scheduled_date and scheduled_time:
        body["scheduled_date"] = scheduled_date
        body["scheduled_time"] = scheduled_time
    return requests.post(API + "/appointments",
                         json=body,
                         headers=hdrs(customer_tok),
                         timeout=30)

async def mongo_delete_appointment(appt_id):
    cli = AsyncIOMotorClient(MONGO_URL)
    db = cli[DB_NAME]
    await db.appointments.delete_one({"appointment_id": appt_id})
    cli.close()

async def mongo_set_service_status(status):
    cli = AsyncIOMotorClient(MONGO_URL)
    db = cli[DB_NAME]
    await db.services.update_one({"service_id": SERVICE_ID}, {"$set": {"status": status}})
    cli.close()

def main():
    target_date = (datetime.now(ZoneInfo("Asia/Kolkata")) + timedelta(days=7)).date().isoformat()
    print(f"target_date (TODAY+7 IST) = {target_date}")

    # Logins
    doc_tok = login(DOCTOR_EMAIL, DOCTOR_PW)
    cust_tok = login(DEMO_EMAIL, DEMO_PW)

    # ---------- T1: validation - manual statuses ----------
    print("\n=== T1: validation ===")
    r = set_status(doc_tok, "closed")
    detail = ""
    try:
        detail = r.json().get("detail", "")
    except Exception:
        pass
    ok = r.status_code == 400 and detail.startswith("Invalid status")
    log("T1.closed-rejected-400", ok, f"{r.status_code} detail='{detail}'")

    for s in ["offline", "paused", "running"]:
        r = set_status(doc_tok, s)
        body = r.json() if r.status_code == 200 else {}
        ok = r.status_code == 200 and body.get("status") == s
        log(f"T1.{s}-200", ok, f"{r.status_code} status={body.get('status') if r.status_code==200 else r.text[:120]}")

    # ---------- T2: offline allows everything ----------
    print("\n=== T2: offline ===")
    r = set_status(doc_tok, "offline")
    log("T2.set-offline", r.status_code == 200, f"{r.status_code}")

    r = requests.get(API + f"/services/{SERVICE_ID}/slots",
                     params={"date": target_date},
                     headers=hdrs(cust_tok), timeout=30)
    j = r.json() if r.status_code == 200 else {}
    locked = j.get("locked")
    slots = j.get("slots", [])
    ok = (r.status_code == 200) and (not locked) and (len(slots) > 0)
    log("T2.slots-not-locked-non-empty", ok, f"status={r.status_code} locked={locked} slots={len(slots)}")

    # Scheduled booking
    r = book(cust_tok, target_date, "10:00")
    ok = r.status_code == 200
    appt_id_sched = None
    if ok:
        appt_id_sched = r.json().get("appointment_id")
    log("T2.scheduled-booking-200", ok, f"{r.status_code} appt={appt_id_sched} {r.text[:200] if not ok else ''}")
    if appt_id_sched:
        asyncio.run(mongo_delete_appointment(appt_id_sched))

    # Live-queue booking
    r = book(cust_tok)
    ok = r.status_code == 200
    appt_id_live = None
    if ok:
        appt_id_live = r.json().get("appointment_id")
    log("T2.live-queue-booking-200", ok, f"{r.status_code} appt={appt_id_live} {r.text[:200] if not ok else ''}")
    if appt_id_live:
        asyncio.run(mongo_delete_appointment(appt_id_live))

    # ---------- T3: paused blocks live-queue, allows scheduled ----------
    print("\n=== T3: paused ===")
    r = set_status(doc_tok, "paused")
    log("T3.set-paused", r.status_code == 200, f"{r.status_code}")

    r = book(cust_tok)  # live queue
    detail = ""
    try:
        detail = r.json().get("detail", "")
    except Exception:
        pass
    ok = r.status_code == 400 and detail.startswith("Provider has paused the live queue.")
    log("T3.live-queue-blocked-400", ok, f"{r.status_code} detail='{detail}'")

    r = book(cust_tok, target_date, "10:00")
    ok = r.status_code == 200
    appt_id_sched2 = None
    if ok:
        appt_id_sched2 = r.json().get("appointment_id")
    log("T3.scheduled-booking-200", ok, f"{r.status_code} appt={appt_id_sched2} {r.text[:200] if not ok else ''}")
    if appt_id_sched2:
        asyncio.run(mongo_delete_appointment(appt_id_sched2))

    # ---------- T4: restore running ----------
    print("\n=== T4: restore running ===")
    r = set_status(doc_tok, "running")
    log("T4.set-running", r.status_code == 200, f"{r.status_code}")

    # ---------- T5: system-locked closed ----------
    print("\n=== T5: system-locked closed (direct mongo) ===")
    asyncio.run(mongo_set_service_status("closed"))
    r = book(cust_tok, target_date, "10:00")
    detail = ""
    try:
        detail = r.json().get("detail", "")
    except Exception:
        pass
    expected_prefix = "Service is currently locked. Bookings will resume once the provider reactivates their subscription."
    ok = r.status_code == 400 and detail.startswith(expected_prefix)
    log("T5.closed-blocks-bookings-400", ok, f"{r.status_code} detail='{detail}'")
    # Restore
    asyncio.run(mongo_set_service_status("running"))

    # Sanity: confirm restored to running
    sresp = requests.get(API + f"/services/{SERVICE_ID}", timeout=30)
    s_json = sresp.json() if sresp.status_code == 200 else {}
    log("T5.restored-running", s_json.get("status") == "running", f"status={s_json.get('status')}")

    # ---------- T6: regression logins ----------
    print("\n=== T6: regression logins ===")
    for em, pw in [(ADMIN_EMAIL, ADMIN_PW), (DOCTOR_EMAIL, DOCTOR_PW), (DEMO_EMAIL, DEMO_PW)]:
        r = requests.post(API + "/auth/login", json={"email": em, "password": pw}, timeout=30)
        log(f"T6.login-{em}", r.status_code == 200, f"{r.status_code}")

    # ---------- summary ----------
    total = len(results)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\n========= {passed}/{total} PASS =========")
    for name, ok, detail in results:
        if not ok:
            print(f"   FAIL {name}: {detail}")
    return 0 if passed == total else 1

if __name__ == "__main__":
    sys.exit(main())
