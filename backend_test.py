"""
Backend regression tests for the 3 review tasks:

1. GET /api/admin/clients/{service_id}/overview
2. GET /api/admin/clients/{service_id}/timeline?days=N
3. GET /api/admin/appointments with date_from, date_to, user_id, limit filters
"""
import os
import sys
import requests

FRONTEND_ENV = "/app/frontend/.env"

def _load_base_url() -> str:
    url = None
    try:
        with open(FRONTEND_ENV) as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                v = v.strip().strip('"').strip("'")
                if k.strip() in ("EXPO_PUBLIC_BACKEND_URL", "REACT_APP_BACKEND_URL"):
                    url = v
                    break
    except Exception:
        pass
    if not url:
        url = os.environ.get("REACT_APP_BACKEND_URL") or os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    assert url, "Backend URL not found"
    return url.rstrip("/")

BASE = _load_base_url()
API = f"{BASE}/api"
print(f"[i] Using API base: {API}")

ADMIN_EMAIL = "admin@queuelive.com"
ADMIN_PASSWORD = "admin123"
CUSTOMER_EMAIL = "demo@queuelive.com"
CUSTOMER_PASSWORD = "demo123"
SERVICE_ID = "svc_demo_clinic"

results = []

def record(name, passed, detail=""):
    status = "PASS" if passed else "FAIL"
    print(f"[{status}] {name} :: {detail[:400]}")
    results.append((name, passed, detail))

def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    r.raise_for_status()
    return r.json()["access_token"], r.json().get("user", {})

def auth_h(token):
    return {"Authorization": f"Bearer {token}"}

def main():
    try:
        admin_token, admin_user = login(ADMIN_EMAIL, ADMIN_PASSWORD)
        record("login.admin", True, f"admin user_id={admin_user.get('user_id')}")
    except Exception as e:
        record("login.admin", False, f"{e}")
        return

    try:
        customer_token, customer_user = login(CUSTOMER_EMAIL, CUSTOMER_PASSWORD)
        record("login.customer", True, f"customer user_id={customer_user.get('user_id')}")
    except Exception as e:
        record("login.customer", False, f"{e}")
        return

    customer_user_id = customer_user.get("user_id")

    # ---------------- 1. overview ----------------
    try:
        r = requests.get(f"{API}/admin/clients/{SERVICE_ID}/overview",
                         headers=auth_h(admin_token), timeout=30)
        if r.status_code != 200:
            record("1a.overview.admin.200", False, f"status={r.status_code} body={r.text[:300]}")
        else:
            body = r.json()
            ok = True
            detail = []
            for key in ("service", "owner", "totals", "today"):
                if key not in body:
                    ok = False
                    detail.append(f"missing key '{key}'")
            totals = body.get("totals") or {}
            for tk in ("appointments", "done", "cancelled", "unique_customers", "live_queue"):
                if tk not in totals:
                    ok = False
                    detail.append(f"totals.{tk} missing")
            today = body.get("today") or {}
            for tk in ("booked", "done", "cancelled"):
                if tk not in today:
                    ok = False
                    detail.append(f"today.{tk} missing")
            svc = body.get("service") or {}
            if svc.get("service_id") != SERVICE_ID:
                ok = False
                detail.append(f"service.service_id mismatch -> {svc.get('service_id')}")
            record("1a.overview.admin.200 + shape", ok,
                   f"totals={totals} today={today} owner_email={(body.get('owner') or {}).get('email')} " + ("; ".join(detail) if detail else ""))
    except Exception as e:
        record("1a.overview.admin.200 + shape", False, f"{e}")

    try:
        r = requests.get(f"{API}/admin/clients/svc_does_not_exist/overview",
                         headers=auth_h(admin_token), timeout=30)
        record("1b.overview.invalid.404", r.status_code == 404, f"status={r.status_code} body={r.text[:200]}")
    except Exception as e:
        record("1b.overview.invalid.404", False, f"{e}")

    try:
        r = requests.get(f"{API}/admin/clients/{SERVICE_ID}/overview",
                         headers=auth_h(customer_token), timeout=30)
        record("1c.overview.nonadmin.403", r.status_code == 403, f"status={r.status_code} body={r.text[:200]}")
    except Exception as e:
        record("1c.overview.nonadmin.403", False, f"{e}")

    # ---------------- 2. timeline ----------------
    try:
        r = requests.get(f"{API}/admin/clients/{SERVICE_ID}/timeline",
                         params={"days": 30}, headers=auth_h(admin_token), timeout=30)
        if r.status_code != 200:
            record("2a.timeline.days=30", False, f"status={r.status_code} body={r.text[:300]}")
        else:
            arr = r.json()
            ok = isinstance(arr, list) and len(arr) == 30
            detail = [f"len={len(arr) if isinstance(arr, list) else 'N/A'}"]
            if ok:
                for e in arr:
                    if not all(k in e for k in ("date", "booked", "done", "cancelled")):
                        ok = False
                        detail.append("missing keys in one entry")
                        break
            if ok:
                dates = [e["date"] for e in arr]
                if dates != sorted(dates):
                    ok = False
                    detail.append(f"not sorted asc; first={dates[0]} last={dates[-1]}")
                else:
                    detail.append(f"first={dates[0]} last={dates[-1]}")
            record("2a.timeline.days=30 shape+order", ok, "; ".join(detail))
    except Exception as e:
        record("2a.timeline.days=30 shape+order", False, f"{e}")

    try:
        r = requests.get(f"{API}/admin/clients/{SERVICE_ID}/timeline",
                         params={"days": 7}, headers=auth_h(admin_token), timeout=30)
        ok = r.status_code == 200 and isinstance(r.json(), list) and len(r.json()) == 7
        record("2b.timeline.days=7", ok, f"status={r.status_code} len={len(r.json()) if r.status_code==200 else 'N/A'}")
    except Exception as e:
        record("2b.timeline.days=7", False, f"{e}")

    try:
        r = requests.get(f"{API}/admin/clients/{SERVICE_ID}/timeline",
                         params={"days": 300}, headers=auth_h(admin_token), timeout=30)
        ok = r.status_code == 200 and isinstance(r.json(), list) and len(r.json()) == 180
        record("2c.timeline.days=300 clamped to 180", ok, f"status={r.status_code} len={len(r.json()) if r.status_code==200 else 'N/A'}")
    except Exception as e:
        record("2c.timeline.days=300 clamped to 180", False, f"{e}")

    try:
        r = requests.get(f"{API}/admin/clients/{SERVICE_ID}/timeline",
                         params={"days": 7}, headers=auth_h(customer_token), timeout=30)
        record("2d.timeline.nonadmin.403", r.status_code == 403, f"status={r.status_code} body={r.text[:200]}")
    except Exception as e:
        record("2d.timeline.nonadmin.403", False, f"{e}")

    # ---------------- 3. /admin/appointments filters ----------------
    try:
        params = {"date_from": "2026-04-01", "date_to": "2026-04-30"}
        r = requests.get(f"{API}/admin/appointments", params=params,
                         headers=auth_h(admin_token), timeout=30)
        if r.status_code != 200:
            record("3a.appts.date_range", False, f"status={r.status_code} body={r.text[:300]}")
        else:
            arr = r.json()
            ok = isinstance(arr, list)
            detail = [f"count={len(arr) if ok else 'N/A'}"]
            if ok:
                bad = []
                for a in arr:
                    sd = a.get("scheduled_date")
                    if not sd or sd < "2026-04-01" or sd > "2026-04-30":
                        bad.append(sd)
                if bad:
                    ok = False
                    detail.append(f"{len(bad)} items outside range (sample={bad[:5]})")
                else:
                    sample = [a.get("scheduled_date") for a in arr[:3]]
                    detail.append(f"sample_dates={sample}")
            record("3a.appts.date_from+date_to", ok, "; ".join(detail))
    except Exception as e:
        record("3a.appts.date_from+date_to", False, f"{e}")

    try:
        r = requests.get(f"{API}/admin/appointments",
                         params={"user_id": customer_user_id},
                         headers=auth_h(admin_token), timeout=30)
        if r.status_code != 200:
            record("3b.appts.user_id", False, f"status={r.status_code} body={r.text[:300]}")
        else:
            arr = r.json()
            ok = isinstance(arr, list)
            detail = [f"count={len(arr)}"]
            if ok:
                bad = [a for a in arr if a.get("user_id") != customer_user_id]
                if bad:
                    ok = False
                    detail.append(f"{len(bad)} items not matching user_id")
            record("3b.appts.user_id", ok, "; ".join(detail))
    except Exception as e:
        record("3b.appts.user_id", False, f"{e}")

    try:
        r = requests.get(f"{API}/admin/appointments", params={"limit": 5},
                         headers=auth_h(admin_token), timeout=30)
        if r.status_code != 200:
            record("3c.appts.limit=5", False, f"status={r.status_code} body={r.text[:300]}")
        else:
            arr = r.json()
            ok = isinstance(arr, list) and len(arr) <= 5
            record("3c.appts.limit=5", ok, f"count={len(arr)}")
    except Exception as e:
        record("3c.appts.limit=5", False, f"{e}")

    # Summary
    total = len(results)
    passed = sum(1 for _, p, _ in results if p)
    print("\n================ SUMMARY ================")
    print(f"{passed}/{total} checks passed")
    for n, p, _ in results:
        print(f"  [{'PASS' if p else 'FAIL'}] {n}")
    if passed != total:
        sys.exit(1)

if __name__ == "__main__":
    main()
