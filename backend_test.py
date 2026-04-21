"""
Backend tests for admin & auth endpoints in /app/backend/server.py.

Covers:
 1. Admin registration blocked (403)
 2. Customer registration still works (200)
 3. /api/auth/change-password self-service (200 / 401 / 400)
 4. /api/admin/stats admin-only guard
 5. /api/admin/stats payload shape
 6. /api/admin/users filtering
 7. Admin create + update + set-password + delete user
 8. Categories list + create + duplicate + in-use delete guard + delete ok
 9. /api/admin/appointments enrichment
"""
import os
import sys
import uuid
import json
from typing import Dict, Any, Optional

import requests
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/") + "/api"
if not BASE.startswith("http"):
    print("FATAL: EXPO_PUBLIC_BACKEND_URL not set")
    sys.exit(1)

print(f"Using backend: {BASE}")

ADMIN_EMAIL = "admin@queuelive.com"
ADMIN_PASSWORD = "admin123"
STAFF_EMAIL = "doctor@queuelive.com"
STAFF_PASSWORD = "doctor123"
CUSTOMER_EMAIL = "demo@queuelive.com"
CUSTOMER_PASSWORD = "demo123"

results = []  # (label, ok, detail)


def record(label: str, ok: bool, detail: str = ""):
    results.append((label, ok, detail))
    flag = "PASS" if ok else "FAIL"
    print(f"[{flag}] {label}" + (f" -- {detail}" if detail else ""))


def auth_headers(token: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def login(email: str, password: str) -> Optional[str]:
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": password}, timeout=30)
    if r.status_code != 200:
        print(f"login fail [{email}] -> {r.status_code} {r.text[:200]}")
        return None
    return r.json()["access_token"]


# ---------------------------------------------------------------------------
# Pre-flight: login all three roles
# ---------------------------------------------------------------------------
admin_token = login(ADMIN_EMAIL, ADMIN_PASSWORD)
staff_token = login(STAFF_EMAIL, STAFF_PASSWORD)
customer_token = login(CUSTOMER_EMAIL, CUSTOMER_PASSWORD)

assert admin_token and staff_token and customer_token, "Seeded demo logins failed – aborting tests"

# Get customer user_id for later
me_r = requests.get(f"{BASE}/auth/me", headers=auth_headers(customer_token)).json()
customer_user_id = me_r["user_id"]
admin_me = requests.get(f"{BASE}/auth/me", headers=auth_headers(admin_token)).json()
admin_user_id = admin_me["user_id"]


# ---------------------------------------------------------------------------
# 1. Admin registration blocked
# ---------------------------------------------------------------------------
r = requests.post(f"{BASE}/auth/register", json={
    "email": f"adm_{uuid.uuid4().hex[:6]}@queuelive.com",
    "password": "Strong12345",
    "name": "Shouldnt Happen",
    "role": "admin",
})
record("1. POST /auth/register role=admin -> 403", r.status_code == 403,
       f"status={r.status_code} body={r.text[:120]}")


# ---------------------------------------------------------------------------
# 2. Customer registration works
# ---------------------------------------------------------------------------
new_cust_email = f"cust_{uuid.uuid4().hex[:6]}@queuelive.com"
r = requests.post(f"{BASE}/auth/register", json={
    "email": new_cust_email,
    "password": "Strong12345",
    "name": "Lisa Rivera",
    "role": "customer",
})
ok = r.status_code == 200 and r.json().get("user", {}).get("role") == "customer"
record("2. POST /auth/register role=customer -> 200", ok,
       f"status={r.status_code}")


# ---------------------------------------------------------------------------
# 3. Change password (self)
# ---------------------------------------------------------------------------
# 3a. Wrong current password -> 401
r = requests.post(f"{BASE}/auth/change-password",
                  headers=auth_headers(customer_token),
                  json={"current_password": "WRONGPASS", "new_password": "something123"})
record("3a. change-password wrong current -> 401", r.status_code == 401,
       f"status={r.status_code} body={r.text[:120]}")

# 3b. Short password <6 -> 400
r = requests.post(f"{BASE}/auth/change-password",
                  headers=auth_headers(customer_token),
                  json={"current_password": CUSTOMER_PASSWORD, "new_password": "abc"})
record("3b. change-password short -> 400", r.status_code == 400,
       f"status={r.status_code} body={r.text[:120]}")

# 3c. Valid change -> 200
temp_pw = "NewPass789!"
r = requests.post(f"{BASE}/auth/change-password",
                  headers=auth_headers(customer_token),
                  json={"current_password": CUSTOMER_PASSWORD, "new_password": temp_pw})
record("3c. change-password valid -> 200", r.status_code == 200,
       f"status={r.status_code}")

# Verify login with new password works, then change back
new_login = login(CUSTOMER_EMAIL, temp_pw)
login_ok = new_login is not None
record("3d. login with new password works", login_ok)

# Change back so other suites stay stable
if new_login:
    r = requests.post(f"{BASE}/auth/change-password",
                      headers=auth_headers(new_login),
                      json={"current_password": temp_pw, "new_password": CUSTOMER_PASSWORD})
    record("3e. change password back -> 200", r.status_code == 200,
           f"status={r.status_code}")


# ---------------------------------------------------------------------------
# 4. Admin-only guard on /admin/stats
# ---------------------------------------------------------------------------
r = requests.get(f"{BASE}/admin/stats", headers=auth_headers(customer_token))
record("4a. /admin/stats as customer -> 403", r.status_code == 403,
       f"status={r.status_code}")

r = requests.get(f"{BASE}/admin/stats", headers=auth_headers(admin_token))
record("4b. /admin/stats as admin -> 200", r.status_code == 200,
       f"status={r.status_code}")


# ---------------------------------------------------------------------------
# 5. /admin/stats payload
# ---------------------------------------------------------------------------
stats = r.json() if r.status_code == 200 else {}
checks = [
    ("users" in stats and all(k in stats["users"] for k in ("customers", "clients", "admins")), "users.customers/clients/admins"),
    (isinstance(stats.get("services"), int), "services int"),
    ("appointments" in stats and all(k in stats["appointments"] for k in ("total", "today")), "appointments.total/today"),
    (isinstance(stats.get("top_clients"), list), "top_clients list"),
]
for cond, label in checks:
    record(f"5. stats payload -> {label}", bool(cond))


# ---------------------------------------------------------------------------
# 6. /admin/users listing
# ---------------------------------------------------------------------------
r = requests.get(f"{BASE}/admin/users", headers=auth_headers(admin_token))
users = r.json() if r.status_code == 200 else []
cond = (
    r.status_code == 200
    and isinstance(users, list)
    and len(users) >= 4
    and all("password" not in u for u in users)
    and all("appointment_count" in u for u in users)
)
record("6a. GET /admin/users full list", cond,
       f"status={r.status_code} count={len(users)}")

r = requests.get(f"{BASE}/admin/users?role=customer", headers=auth_headers(admin_token))
cust_list = r.json() if r.status_code == 200 else []
cond = r.status_code == 200 and all(u["role"] == "customer" for u in cust_list) and len(cust_list) >= 1
record("6b. GET /admin/users?role=customer filter", cond,
       f"status={r.status_code} count={len(cust_list)}")

r = requests.get(f"{BASE}/admin/users?q=demo", headers=auth_headers(admin_token))
match_list = r.json() if r.status_code == 200 else []
found_demo = any("demo" in (u.get("email", "") + u.get("name", "")).lower() for u in match_list)
record("6c. GET /admin/users?q=demo returns Demo Customer", found_demo,
       f"status={r.status_code} count={len(match_list)}")


# ---------------------------------------------------------------------------
# 7. Admin create + update + set-password + delete user
# ---------------------------------------------------------------------------
temp_email = f"temp_{uuid.uuid4().hex[:6]}@queuelive.com"
r = requests.post(f"{BASE}/admin/users", headers=auth_headers(admin_token), json={
    "email": temp_email,
    "password": "Passw0rd!",
    "name": "Temp Tester",
    "role": "customer",
    "phone": "555-0100",
})
cond = r.status_code == 200 and "password" not in r.json() and r.json().get("email") == temp_email
new_user_id = r.json().get("user_id") if r.status_code == 200 else None
record("7a. POST /admin/users create -> 200 (no password field)", cond,
       f"status={r.status_code} id={new_user_id}")

# Creating admin via admin endpoint -> 400
r = requests.post(f"{BASE}/admin/users", headers=auth_headers(admin_token), json={
    "email": f"adm2_{uuid.uuid4().hex[:6]}@queuelive.com",
    "password": "Passw0rd!",
    "name": "Should Fail",
    "role": "admin",
})
record("7b. POST /admin/users role=admin -> 400", r.status_code == 400,
       f"status={r.status_code}")

if new_user_id:
    # PATCH
    r = requests.patch(f"{BASE}/admin/users/{new_user_id}",
                       headers=auth_headers(admin_token),
                       json={"name": "Updated", "phone": "999"})
    cond = r.status_code == 200 and r.json().get("name") == "Updated" and r.json().get("phone") == "999"
    record("7c. PATCH /admin/users/{id} -> 200", cond, f"status={r.status_code}")

    # Set password
    r = requests.post(f"{BASE}/admin/users/{new_user_id}/set-password",
                      headers=auth_headers(admin_token),
                      json={"new_password": "newpass123"})
    record("7d. POST /admin/users/{id}/set-password -> 200", r.status_code == 200,
           f"status={r.status_code}")

    # Login with new password
    tok = login(temp_email, "newpass123")
    record("7e. login with admin-set password works", tok is not None)

    # DELETE
    r = requests.delete(f"{BASE}/admin/users/{new_user_id}", headers=auth_headers(admin_token))
    record("7f. DELETE /admin/users/{id} -> 200", r.status_code == 200,
           f"status={r.status_code}")

# DELETE admin -> 403
r = requests.delete(f"{BASE}/admin/users/{admin_user_id}", headers=auth_headers(admin_token))
record("7g. DELETE /admin/users/{admin_id} -> 403", r.status_code == 403,
       f"status={r.status_code}")


# ---------------------------------------------------------------------------
# 8. Categories
# ---------------------------------------------------------------------------
# Clean up any leftover pharmacy from earlier runs
requests.delete(f"{BASE}/admin/categories/pharmacy", headers=auth_headers(admin_token))

r = requests.get(f"{BASE}/categories", headers=auth_headers(customer_token))
cats = r.json() if r.status_code == 200 else []
slugs = {c.get("slug") for c in cats}
required_slugs = {"clinic", "salon", "dental", "government", "bank", "restaurant", "other"}
cond = r.status_code == 200 and required_slugs.issubset(slugs)
record("8a. GET /categories returns 7 defaults", cond,
       f"status={r.status_code} slugs={sorted(slugs)}")

# Create pharmacy
r = requests.post(f"{BASE}/admin/categories", headers=auth_headers(admin_token), json={
    "slug": "pharmacy", "label": "Pharmacy", "icon": "medical-outline"
})
record("8b. POST /admin/categories pharmacy -> 200", r.status_code == 200,
       f"status={r.status_code}")

# Duplicate
r = requests.post(f"{BASE}/admin/categories", headers=auth_headers(admin_token), json={
    "slug": "pharmacy", "label": "Pharmacy2", "icon": "medical-outline"
})
record("8c. POST /admin/categories duplicate -> 400", r.status_code == 400,
       f"status={r.status_code}")

# Delete in-use -> 400
r = requests.delete(f"{BASE}/admin/categories/clinic", headers=auth_headers(admin_token))
record("8d. DELETE /admin/categories/clinic (in use) -> 400", r.status_code == 400,
       f"status={r.status_code}")

# Delete pharmacy -> 200
r = requests.delete(f"{BASE}/admin/categories/pharmacy", headers=auth_headers(admin_token))
record("8e. DELETE /admin/categories/pharmacy -> 200", r.status_code == 200,
       f"status={r.status_code}")


# ---------------------------------------------------------------------------
# 9. /admin/appointments enrichment
# ---------------------------------------------------------------------------
r = requests.get(f"{BASE}/admin/appointments", headers=auth_headers(admin_token))
appts = r.json() if r.status_code == 200 else []
cond = r.status_code == 200 and isinstance(appts, list)
has_enrichment = False
if appts:
    # Enrichment: all docs have service_name; at least one real user appt has user_email
    has_service_names = all("service_name" in a for a in appts)
    non_walkin = [a for a in appts if not str(a.get("user_id", "")).startswith("walkin_")]
    has_user_email = any("user_email" in a for a in non_walkin) if non_walkin else True
    has_enrichment = has_service_names and has_user_email

record("9. GET /admin/appointments enriched", cond and has_enrichment,
       f"status={r.status_code} count={len(appts)} enriched={has_enrichment}")


# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
print("\n" + "=" * 70)
passed = sum(1 for _, ok, _ in results if ok)
failed = [r for r in results if not r[1]]
print(f"RESULT: {passed}/{len(results)} passed")
if failed:
    print("FAILURES:")
    for label, _, detail in failed:
        print(f"  - {label} :: {detail}")
    sys.exit(1)
sys.exit(0)
