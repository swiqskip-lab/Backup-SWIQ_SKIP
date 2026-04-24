"""
Backend regression test for admin growth analytics / subscribed list / CSV exports.
Targets the public preview URL via EXPO_PUBLIC_BACKEND_URL from /app/frontend/.env.
"""
import os
import sys
import json
import requests
from pathlib import Path

env_path = Path("/app/frontend/.env")
BASE = None
for line in env_path.read_text().splitlines():
    if line.startswith("EXPO_PUBLIC_BACKEND_URL=") or line.startswith("REACT_APP_BACKEND_URL="):
        BASE = line.split("=", 1)[1].strip().strip('"')
API = BASE.rstrip("/") + "/api"
print(f"Testing against: {API}")

ADMIN = ("admin@queuelive.com", "admin123")
DOCTOR = ("doctor@queuelive.com", "doctor123")

PASS = []
FAIL = []

def check(ok, label, detail=""):
    if ok:
        PASS.append(label)
        print(f"  OK  {label}")
    else:
        FAIL.append((label, detail))
        print(f"  FAIL {label}   -- {detail}")

def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, f"login failed {email}: {r.status_code} {r.text}"
    return r.json()["access_token"]

def H(token):
    return {"Authorization": f"Bearer {token}"}

def hdr():
    print(f"\n=== {sys._getframe(1).f_code.co_name} ===")

admin_tok = login(*ADMIN)
doctor_tok = login(*DOCTOR)
print("admin token OK, doctor token OK")

def test_A_growth():
    hdr()
    r = requests.get(f"{API}/admin/analytics/growth", params={"granularity": "day", "days": 30},
                     headers=H(admin_tok), timeout=30)
    check(r.status_code == 200, "A1 growth day=30 status 200", f"got {r.status_code} {r.text[:200]}")
    if r.status_code == 200:
        j = r.json()
        check(j.get("granularity") == "day", "A1 granularity=='day'", f"got {j.get('granularity')}")
        check(len(j.get("buckets", [])) == 30, "A1 buckets length 30", f"got {len(j.get('buckets', []))}")
        for a in ["new_customers", "new_clients", "appointments", "completed", "cancelled"]:
            check(len(j.get(a, [])) == 30, f"A1 {a} length 30", f"got {len(j.get(a, []))}")
        totals = j.get("totals", {})
        for k in ["customers", "clients", "appointments", "completed", "cancelled", "all_customers", "all_clients"]:
            v = totals.get(k)
            check(isinstance(v, int) and v >= 0, f"A1 totals.{k} int>=0", f"got {v!r}")
        check(totals.get("all_customers", -1) >= totals.get("customers", -1),
              "A1 all_customers >= customers",
              f"all_customers={totals.get('all_customers')} customers={totals.get('customers')}")
        check(totals.get("all_clients", -1) >= totals.get("clients", -1),
              "A1 all_clients >= clients",
              f"all_clients={totals.get('all_clients')} clients={totals.get('clients')}")

    r = requests.get(f"{API}/admin/analytics/growth", params={"granularity": "month"},
                     headers=H(admin_tok), timeout=30)
    check(r.status_code == 200, "A2 growth month status 200", f"got {r.status_code}")
    if r.status_code == 200:
        j = r.json()
        check(len(j.get("buckets", [])) == 12, "A2 buckets length 12", f"got {len(j.get('buckets', []))}")
        for a in ["new_customers", "new_clients", "appointments", "completed", "cancelled"]:
            check(len(j.get(a, [])) == 12, f"A2 {a} length 12", f"got {len(j.get(a, []))}")

    r = requests.get(f"{API}/admin/analytics/growth", params={"granularity": "year"},
                     headers=H(admin_tok), timeout=30)
    check(r.status_code == 200, "A3 growth year status 200", f"got {r.status_code}")
    if r.status_code == 200:
        j = r.json()
        check(len(j.get("buckets", [])) == 5, "A3 buckets length 5", f"got {len(j.get('buckets', []))}")
        for a in ["new_customers", "new_clients", "appointments", "completed", "cancelled"]:
            check(len(j.get(a, [])) == 5, f"A3 {a} length 5", f"got {len(j.get(a, []))}")

    r = requests.get(f"{API}/admin/analytics/growth", params={"granularity": "day", "days": 30},
                     headers=H(doctor_tok), timeout=30)
    check(r.status_code == 403, "A4 doctor growth -> 403", f"got {r.status_code} {r.text[:200]}")


def test_B_subscribed():
    hdr()
    r = requests.get(f"{API}/admin/subscribed", headers=H(admin_tok), timeout=30)
    check(r.status_code == 200, "B1 subscribed admin 200", f"got {r.status_code} {r.text[:200]}")
    rows = []
    if r.status_code == 200:
        j = r.json()
        check("rows" in j and "as_of" in j, "B1 has rows + as_of", f"keys={list(j.keys())}")
        rows = j.get("rows", [])
        required = ["service_id", "name", "category", "provider_name", "location", "client_code",
                    "status", "plan", "expires_at", "days_left", "trial_used",
                    "owner_name", "owner_email", "owner_phone", "owner_address"]
        missing_total = []
        for i, row in enumerate(rows):
            miss = [k for k in required if k not in row]
            if miss:
                missing_total.append((i, miss))
        check(not missing_total,
              f"B1 all rows contain required keys (rows={len(rows)})",
              f"missing: {missing_total[:3]}")

        rank = {"active": 0, "trial": 1, "expired": 2, "cancelled": 3, "none": 4}
        statuses = [r0.get("status", "none") for r0 in rows]
        ranks = [rank.get(s, 99) for s in statuses]
        check(ranks == sorted(ranks), "B2 rows sorted active->trial->expired->cancelled->none",
              f"statuses={statuses}")

        active = [r0 for r0 in rows if r0.get("status") == "active"]
        active_int_dl = [r0.get("days_left") for r0 in active if isinstance(r0.get("days_left"), int)]
        check(active_int_dl == sorted(active_int_dl),
              "B2 active rows days_left ASC",
              f"days_left list={active_int_dl}")

    r = requests.get(f"{API}/admin/subscribed", headers=H(doctor_tok), timeout=30)
    check(r.status_code == 403, "B3 doctor subscribed -> 403", f"got {r.status_code} {r.text[:200]}")


def test_C_csv():
    hdr()
    kinds = ["customers", "clients", "appointments", "subscribed", "growth"]
    for kind in kinds:
        r = requests.get(f"{API}/admin/export/{kind}.csv", headers=H(admin_tok), timeout=30)
        check(r.status_code == 200, f"C-1 {kind}.csv admin 200", f"got {r.status_code} {r.text[:200]}")
        if r.status_code != 200:
            continue
        ctype = r.headers.get("Content-Type", "")
        check(ctype.startswith("text/csv"), f"C-1 {kind}.csv Content-Type text/csv", f"got {ctype}")
        cd = r.headers.get("Content-Disposition", "")
        check("attachment" in cd and f"{kind}.csv" in cd,
              f"C-1 {kind}.csv Content-Disposition attachment+filename",
              f"got '{cd}'")
        body = r.text
        check(len(body) > 0, f"C-1 {kind}.csv body non-empty", f"len={len(body)}")
        first = body.splitlines()[0] if body else ""
        check("," in first, f"C-1 {kind}.csv header has commas", f"first='{first[:120]}'")

        r2 = requests.get(f"{API}/admin/export/{kind}.csv", headers=H(doctor_tok), timeout=30)
        check(r2.status_code == 403, f"C-3 {kind}.csv doctor -> 403", f"got {r2.status_code} {r2.text[:200]}")

    r = requests.get(f"{API}/admin/export/growth.csv", params={"granularity": "month"},
                     headers=H(admin_tok), timeout=30)
    check(r.status_code == 200, "C-2 growth.csv?granularity=month admin 200", f"got {r.status_code} {r.text[:200]}")
    if r.status_code == 200:
        ctype = r.headers.get("Content-Type", "")
        check(ctype.startswith("text/csv"), "C-2 growth.csv month Content-Type text/csv", f"got {ctype}")
        body = r.text
        lines = [ln for ln in body.splitlines() if ln != ""]
        check(len(lines) == 13, "C-2 growth.csv month has 1 header + 12 data rows",
              f"got {len(lines)} non-empty lines")


def test_D_regression():
    hdr()
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN[0], "password": ADMIN[1]}, timeout=30)
    check(r.status_code == 200, "D1 admin login 200", f"got {r.status_code}")
    r = requests.post(f"{API}/auth/login", json={"email": DOCTOR[0], "password": DOCTOR[1]}, timeout=30)
    check(r.status_code == 200, "D1 doctor login 200", f"got {r.status_code}")

    r = requests.get(f"{API}/admin/stats", headers=H(admin_tok), timeout=30)
    check(r.status_code == 200, "D2 admin/stats 200", f"got {r.status_code}")

    r = requests.get(f"{API}/admin/clients/live", headers=H(admin_tok), timeout=30)
    check(r.status_code == 200, "D3 admin/clients/live 200", f"got {r.status_code} {r.text[:200]}")


test_A_growth()
test_B_subscribed()
test_C_csv()
test_D_regression()

print("\n" + "=" * 60)
print(f"PASS: {len(PASS)}  FAIL: {len(FAIL)}")
if FAIL:
    print("\nFAILURES:")
    for l, d in FAIL:
        print(f"  FAIL {l}: {d}")
    sys.exit(1)
else:
    print("All checks passed.")
    sys.exit(0)
