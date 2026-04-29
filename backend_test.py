"""
Backend tests for SWIQ production bug fixes:
  FIX 1 - is_user_subscribed() auto-trial seeding for brand-new clients
  FIX 2 - (frontend-only, not tested here)
Also covers:
  T2 - offline service still allows customer bookings
  T3 - cleanup
  T4 - basic regression (logins, /api/services)
"""
import os
import asyncio
import sys
from datetime import datetime, timedelta, timezone

import requests
from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ.get("DB_NAME", "test_database")

# Resolve backend public URL from frontend .env
FRONTEND_ENV = "/app/frontend/.env"
BASE = None
with open(FRONTEND_ENV) as f:
    for line in f:
        if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            BASE = line.split("=", 1)[1].strip().strip('"')
if not BASE:
    sys.exit("Could not resolve backend URL")
API = BASE.rstrip("/") + "/api"
print(f"Testing backend: {API}")

ADMIN = ("admin@queuelive.com", "admin123")
DOCTOR = ("doctor@queuelive.com", "doctor123")
CUSTOMER = ("demo@queuelive.com", "demo123")

results = []


def check(name, cond, detail=""):
    status = "PASS" if cond else "FAIL"
    results.append((status, name, detail))
    print(f"[{status}] {name}  {detail}")
    return cond


def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, f"Login failed for {email}: {r.status_code} {r.text}"
    return r.json()["access_token"]


def hdr(tok):
    return {"Authorization": f"Bearer {tok}"}


async def mongo_prep(doctor_email):
    client = AsyncIOMotorClient(MONGO_URL)
    db = client[DB_NAME]
    user = await db.users.find_one({"email": doctor_email}, {"_id": 0, "user_id": 1, "email": 1})
    if not user:
        raise RuntimeError("doctor user not found")
    uid = user["user_id"]
    del_res = await db.subscriptions.delete_many({"user_id": uid})
    await db.services.update_one(
        {"service_id": "svc_demo_clinic"},
        {"$set": {"status": "running"}},
    )
    client.close()
    return uid, del_res.deleted_count


async def mongo_check_trial(uid):
    client = AsyncIOMotorClient(MONGO_URL)
    db = client[DB_NAME]
    sub = await db.subscriptions.find_one({"user_id": uid}, {"_id": 0})
    client.close()
    return sub


async def mongo_delete_appt(appt_id):
    client = AsyncIOMotorClient(MONGO_URL)
    db = client[DB_NAME]
    await db.appointments.delete_one({"appointment_id": appt_id})
    client.close()


def main():
    admin_tok = login(*ADMIN)
    check("admin login", True)
    doctor_tok = login(*DOCTOR)
    check("doctor login", True)
    customer_tok = login(*CUSTOMER)
    check("customer login", True)

    # =============== T1 — auto-trial fix ===============
    print("\n=== T1 — auto-trial subscription seeding ===")

    r = requests.put(
        f"{API}/admin/subscription/config",
        json={"enabled": True, "free_trial_days": 14, "payment_mode": "mock"},
        headers=hdr(admin_tok),
        timeout=30,
    )
    check("PUT /admin/subscription/config enabled=true", r.status_code == 200,
          f"status={r.status_code} body={r.text[:200]}")

    doctor_uid, deleted = asyncio.run(mongo_prep(DOCTOR[0]))
    print(f"  doctor user_id={doctor_uid}, deleted {deleted} subscription records")
    check("mongo cleanup (subs deleted, service=running)", True)

    r = requests.get(f"{API}/services/svc_demo_clinic", headers=hdr(doctor_tok), timeout=30)
    svc_body = r.json() if r.status_code == 200 else {}
    check("T1a GET /services/svc_demo_clinic (doctor) -> 200", r.status_code == 200,
          f"status={r.status_code}")
    check("T1b service.status == 'running' (NOT 'closed') after auto-trial seed",
          svc_body.get("status") == "running", f"status={svc_body.get('status')!r}")

    sub = asyncio.run(mongo_check_trial(doctor_uid))
    has_trial = bool(sub and sub.get("status") == "trial" and sub.get("trial_ends_at"))
    trial_future = False
    if has_trial:
        te = sub["trial_ends_at"]
        if isinstance(te, str):
            te = datetime.fromisoformat(te.replace("Z", "+00:00"))
        if te.tzinfo is None:
            te = te.replace(tzinfo=timezone.utc)
        trial_future = te > datetime.now(timezone.utc)
    check("T1c Mongo: doctor has status=='trial' with trial_ends_at in the future",
          has_trial and trial_future, f"sub={sub}")

    r = requests.post(f"{API}/services/svc_demo_clinic/status",
                      json={"status": "offline"}, headers=hdr(doctor_tok), timeout=30)
    check("T1d POST /services/svc_demo_clinic/status offline -> 200",
          r.status_code == 200 and r.json().get("status") == "offline",
          f"status={r.status_code} body={r.text[:200]}")

    r = requests.get(f"{API}/services/svc_demo_clinic", headers=hdr(doctor_tok), timeout=30)
    status_seen = r.json().get("status") if r.status_code == 200 else None
    check("T1e GET after manual offline shows 'offline' (NOT clobbered to 'closed')",
          r.status_code == 200 and status_seen == "offline", f"status_seen={status_seen!r}")

    # =============== T2 — offline still allows customer bookings ===============
    print("\n=== T2 — offline allows customer bookings ===")
    ist = timezone(timedelta(hours=5, minutes=30))
    target_date = (datetime.now(ist) + timedelta(days=7)).strftime("%Y-%m-%d")

    r = requests.post(f"{API}/appointments",
                      json={"service_id": "svc_demo_clinic",
                            "scheduled_date": target_date, "scheduled_time": "10:00"},
                      headers=hdr(customer_tok), timeout=30)
    ok = r.status_code == 200
    appt_id = r.json().get("appointment_id") if ok else None
    check("T2 POST /appointments while offline -> 200", ok,
          f"status={r.status_code} body={r.text[:300]}")
    if appt_id:
        asyncio.run(mongo_delete_appt(appt_id))
        print(f"  cleaned up appointment {appt_id}")

    # =============== T3 — cleanup ===============
    print("\n=== T3 — cleanup ===")
    r = requests.post(f"{API}/services/svc_demo_clinic/status",
                      json={"status": "running"}, headers=hdr(doctor_tok), timeout=30)
    check("T3a restore service status=running",
          r.status_code == 200 and r.json().get("status") == "running",
          f"status={r.status_code}")

    r = requests.put(f"{API}/admin/subscription/config",
                     json={"enabled": False}, headers=hdr(admin_tok), timeout=30)
    check("T3b disable subscription mode", r.status_code == 200, f"status={r.status_code}")

    # =============== T4 — regression ===============
    print("\n=== T4 — regression ===")
    for email, pw, label in [(ADMIN[0], ADMIN[1], "admin"),
                              (DOCTOR[0], DOCTOR[1], "doctor"),
                              (CUSTOMER[0], CUSTOMER[1], "customer")]:
        r = requests.post(f"{API}/auth/login",
                          json={"email": email, "password": pw}, timeout=30)
        check(f"T4 login {label}", r.status_code == 200, f"status={r.status_code}")

    r = requests.get(f"{API}/services", headers=hdr(customer_tok), timeout=30)
    services_ok = r.status_code == 200 and isinstance(r.json(), list) and len(r.json()) > 0
    check("T4 GET /services (customer) -> 200 list", services_ok, f"status={r.status_code}")
    if services_ok:
        missing = [s.get("service_id") for s in r.json() if "has_published_availability" not in s]
        check("T4 every service has 'has_published_availability' flag",
              not missing, f"missing_on={missing}")

    print("\n================ SUMMARY ================")
    fails = [x for x in results if x[0] == "FAIL"]
    for s, n, _ in results:
        print(f"[{s}] {n}")
    print(f"\nTotal: {len(results)}, PASS: {len(results) - len(fails)}, FAIL: {len(fails)}")
    if fails:
        sys.exit(1)


if __name__ == "__main__":
    main()
