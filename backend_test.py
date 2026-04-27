"""Backend tests: subscription enforcement on slots endpoint + bank_details removal."""
import os
import sys
import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests

# --- Resolve public preview URL from frontend/.env ---
FRONTEND_ENV = Path("/app/frontend/.env")
BASE = None
for line in FRONTEND_ENV.read_text().splitlines():
    if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
        BASE = line.split("=", 1)[1].strip().strip('"')
        break
assert BASE, "Could not find EXPO_PUBLIC_BACKEND_URL"
API = f"{BASE}/api"
print(f"Using API base: {API}")

results = []

def check(label, ok, detail=""):
    status = "PASS" if ok else "FAIL"
    results.append((status, label, detail))
    print(f"[{status}] {label}{(' :: ' + detail) if detail else ''}")
    return ok

def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    r.raise_for_status()
    return r.json()["access_token"], r.json().get("user", {})

# ---- T0 setup ----
print("\n=== T0 SETUP ===")
admin_tok, admin_user = login("admin@queuelive.com", "admin123")
doctor_tok, doctor_user = login("doctor@queuelive.com", "doctor123")
check("T0 admin login", bool(admin_tok))
check("T0 doctor login", bool(doctor_tok))
DOCTOR_USER_ID = doctor_user.get("user_id")
SERVICE_ID = "svc_demo_clinic"
target_date = (datetime.now(timezone.utc) + timedelta(days=7)).strftime("%Y-%m-%d")
print(f"target_date={target_date}, doctor.user_id={DOCTOR_USER_ID}")

A = {"Authorization": f"Bearer {admin_tok}"}
D = {"Authorization": f"Bearer {doctor_tok}"}

# ---- T1 admin config: bank_details removal ----
print("\n=== T1 SUBSCRIPTION CONFIG (no bank_details) ===")
r = requests.get(f"{API}/admin/subscription/config", headers=A, timeout=30)
check("T1 GET /admin/subscription/config 200", r.status_code == 200, str(r.status_code))
cfg_initial = r.json() if r.status_code == 200 else {}
existing_plans = cfg_initial.get("plans", {})
check(
    "T1 GET config has NO bank_details key",
    "bank_details" not in cfg_initial,
    f"keys={list(cfg_initial.keys())}",
)

r = requests.put(f"{API}/admin/subscription/config", headers=A, json={"enabled": False}, timeout=30)
check("T1 PUT enabled=false 200", r.status_code == 200, str(r.status_code))
body = r.json() if r.status_code == 200 else {}
check("T1 PUT response NO bank_details", "bank_details" not in body)

full_body = {
    "enabled": False,
    "free_trial_days": 14,
    "plans": existing_plans,
    "payment_mode": "mock",
    "razorpay_key_id": "",
}
r = requests.put(f"{API}/admin/subscription/config", headers=A, json=full_body, timeout=30)
check("T1 PUT full (no bank_details) 200", r.status_code == 200, str(r.status_code))

r = requests.get(f"{API}/subscription/mine", headers=D, timeout=30)
check("T1 GET /subscription/mine doctor 200", r.status_code == 200)
mine = r.json() if r.status_code == 200 else {}
check("T1 /subscription/mine NO bank_details", "bank_details" not in mine, f"keys={list(mine.keys())}")

# ---- T2 ----
print("\n=== T2 SUBSCRIPTION OFF: SLOTS AVAILABLE ===")
r = requests.get(f"{API}/services/{SERVICE_ID}/slots", params={"date": target_date}, timeout=30)
check("T2 GET /slots 200", r.status_code == 200, str(r.status_code))
data = r.json() if r.status_code == 200 else {}
check("T2 available == true", data.get("available") is True,
      f"available={data.get('available')}, reason={data.get('reason')}")
check("T2 slots non-empty array",
      isinstance(data.get("slots"), list) and len(data.get("slots", [])) > 0,
      f"len={len(data.get('slots', [])) if isinstance(data.get('slots'), list) else 'N/A'}")
check("T2 NO 'locked' key (or false)",
      ("locked" not in data) or (data.get("locked") is False),
      f"locked={data.get('locked')}")

# ---- T3 ----
print("\n=== T3 ENABLE SUBSCRIPTION + FORCE EXPIRED ===")
on_body = {
    "enabled": True,
    "free_trial_days": 14,
    "plans": existing_plans,
    "payment_mode": "mock",
}
r = requests.put(f"{API}/admin/subscription/config", headers=A, json=on_body, timeout=30)
check("T3 PUT enable=true 200", r.status_code == 200, str(r.status_code))


async def force_expire_doctor():
    from motor.motor_asyncio import AsyncIOMotorClient
    from dotenv import load_dotenv
    load_dotenv("/app/backend/.env")
    mongo_url = os.environ["MONGO_URL"]
    db_name = os.environ["DB_NAME"]
    client = AsyncIOMotorClient(mongo_url)
    db = client[db_name]
    yesterday = datetime.now(timezone.utc) - timedelta(days=1)
    sub = await db.subscriptions.find_one({"user_id": DOCTOR_USER_ID})
    if not sub:
        print("  no sub doc — must trigger trial creation first")
        client.close()
        return False
    await db.subscriptions.update_one(
        {"user_id": DOCTOR_USER_ID},
        {"$set": {
            "status": "expired",
            "expires_at": yesterday,
            "trial_ends_at": yesterday,
            "updated_at": datetime.now(timezone.utc),
        }},
    )
    await db.services.update_one(
        {"service_id": SERVICE_ID},
        {"$set": {"status": "closed"}},
    )
    print("  forced expired + closed")
    client.close()
    return True

ok = asyncio.run(force_expire_doctor())
if not ok:
    requests.get(f"{API}/subscription/mine", headers=D, timeout=30)
    asyncio.run(force_expire_doctor())

r = requests.get(f"{API}/services/{SERVICE_ID}", timeout=30)
svc = r.json() if r.status_code == 200 else {}
check("T3 GET /services/{id} 200", r.status_code == 200, str(r.status_code))
check("T3 service.status == closed", svc.get("status") == "closed", f"status={svc.get('status')}")

# ---- T4 ----
print("\n=== T4 SLOTS LOCKED ===")
r = requests.get(f"{API}/services/{SERVICE_ID}/slots", params={"date": target_date}, timeout=30)
check("T4 GET /slots 200", r.status_code == 200, str(r.status_code))
data = r.json() if r.status_code == 200 else {}
check("T4 available == false", data.get("available") is False, f"available={data.get('available')}")
check("T4 locked == true", data.get("locked") is True, f"locked={data.get('locked')}")
check("T4 slots == []", data.get("slots") == [], f"slots={data.get('slots')}")
reason = data.get("reason") or ""
check("T4 reason starts with 'Service is currently locked'",
      reason.startswith("Service is currently locked"), f"reason={reason!r}")

# ---- T5 ----
print("\n=== T5 SUBSCRIBE → RE-OPEN ===")
r = requests.post(f"{API}/subscription/subscribe", headers=D, json={"plan": "monthly"}, timeout=30)
check("T5 POST /subscription/subscribe monthly 200", r.status_code == 200,
      f"{r.status_code} body={r.text[:200]}")

r = requests.get(f"{API}/services/{SERVICE_ID}", timeout=30)
svc = r.json() if r.status_code == 200 else {}
check("T5 service.status == running", svc.get("status") == "running", f"status={svc.get('status')}")

r = requests.get(f"{API}/services/{SERVICE_ID}/slots", params={"date": target_date}, timeout=30)
data = r.json() if r.status_code == 200 else {}
check("T5 GET /slots 200", r.status_code == 200, str(r.status_code))
check("T5 available == true", data.get("available") is True, f"available={data.get('available')}")
check("T5 slots non-empty",
      isinstance(data.get("slots"), list) and len(data.get("slots", [])) > 0)
check("T5 NO 'locked' field (or false)",
      ("locked" not in data) or (data.get("locked") is False),
      f"locked={data.get('locked')}")

# ---- T6 cleanup ----
print("\n=== T6 CLEANUP ===")
r = requests.put(f"{API}/admin/subscription/config", headers=A, json={"enabled": False}, timeout=30)
check("T6 PUT enable=false 200", r.status_code == 200)

r = requests.get(f"{API}/services/{SERVICE_ID}", timeout=30)
svc = r.json() if r.status_code == 200 else {}
check("T6 svc_demo_clinic.status == running", svc.get("status") == "running",
      f"status={svc.get('status')}")

for em, pw in [("admin@queuelive.com", "admin123"),
               ("doctor@queuelive.com", "doctor123"),
               ("demo@queuelive.com", "demo123")]:
    r = requests.post(f"{API}/auth/login", json={"email": em, "password": pw}, timeout=30)
    check(f"T6 login {em} 200", r.status_code == 200, str(r.status_code))

# ---- summary ----
print("\n" + "=" * 60)
passes = sum(1 for s, *_ in results if s == "PASS")
fails = [r for r in results if r[0] == "FAIL"]
print(f"TOTAL: {passes}/{len(results)} PASS, {len(fails)} FAIL")
for s, label, detail in fails:
    print(f"  - {label}: {detail}")
sys.exit(0 if not fails else 1)
