"""Backend tests — No-published-availability hides dates/slots and blocks booking."""
import sys
from datetime import datetime, timedelta, timezone as dt_tz
import requests

FRONTEND_ENV = "/app/frontend/.env"
BASE = None
try:
    with open(FRONTEND_ENV) as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE = line.split("=", 1)[1].strip().strip('"').rstrip("/")
                break
except Exception:
    pass
if not BASE:
    print("Could not read EXPO_PUBLIC_BACKEND_URL from frontend/.env", file=sys.stderr)
    sys.exit(1)

API = f"{BASE}/api"
print(f"Testing against: {API}")

DOCTOR = {"email": "doctor@queuelive.com", "password": "doctor123"}
CUSTOMER = {"email": "demo@queuelive.com", "password": "demo123"}
ADMIN = {"email": "admin@queuelive.com", "password": "admin123"}
SERVICE_ID = "svc_demo_clinic"

results = []


def log(name, ok, detail=""):
    mark = "PASS" if ok else "FAIL"
    msg = f"[{mark}] {name}" + (f" — {detail}" if detail else "")
    print(msg)
    results.append((name, ok, detail))


def login(creds):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=30)
    r.raise_for_status()
    return r.json()["access_token"]


def auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def future_ist_date(days_out=7):
    ist = dt_tz(timedelta(hours=5, minutes=30))
    return (datetime.now(ist) + timedelta(days=days_out)).strftime("%Y-%m-%d")


# ---------- T0 — setup ----------
doctor_tok = login(DOCTOR)
customer_tok = login(CUSTOMER)
admin_tok = login(ADMIN)
log("T0 logins (admin/doctor/customer)", True)

target_date = future_ist_date(7)
print(f"Using target date (TODAY+7 IST): {target_date}")

# Capture ORIGINAL shifts and overrides BEFORE T3
r = requests.get(f"{API}/services/{SERVICE_ID}", headers=auth(customer_tok), timeout=30)
assert r.status_code == 200, r.text
orig_service = r.json()
orig_shifts = orig_service.get("shifts") or []
orig_overrides = orig_service.get("date_shift_overrides") or {}
print(f"Captured original shifts ({len(orig_shifts)}): {orig_shifts}")
print(f"Captured original overrides: {list(orig_overrides.keys()) if orig_overrides else 'none'}")

# ---------- T1 ----------
try:
    r = requests.get(f"{API}/services/{SERVICE_ID}", headers=auth(customer_tok), timeout=30)
    j = r.json()
    ok = r.status_code == 200 and j.get("has_published_availability") is True
    log("T1 GET /services/svc_demo_clinic → has_published_availability True", ok,
        f"status={r.status_code}, hpa={j.get('has_published_availability')!r}")
except Exception as e:
    log("T1", False, str(e))

# ---------- T2 ----------
try:
    r = requests.get(f"{API}/services/{SERVICE_ID}/slots?date={target_date}",
                     headers=auth(customer_tok), timeout=30)
    j = r.json()
    ok = r.status_code == 200 and j.get("available") is True and len(j.get("slots", [])) > 0
    log(f"T2 GET /slots?date={target_date} → available=True, slots non-empty", ok,
        f"status={r.status_code}, available={j.get('available')}, slots={len(j.get('slots', []))}")
except Exception as e:
    log("T2", False, str(e))

# ---------- T3 ----------
try:
    r = requests.post(f"{API}/services/{SERVICE_ID}/availability",
                      json={"shifts": [], "date_shift_overrides": {}},
                      headers=auth(doctor_tok), timeout=30)
    log("T3 POST /availability with empty shifts", r.status_code == 200,
        f"status={r.status_code}")
except Exception as e:
    log("T3", False, str(e))

# ---------- T4 ----------
try:
    r = requests.get(f"{API}/services", headers=auth(customer_tok), timeout=30)
    services = r.json()
    svc = next((s for s in services if s.get("service_id") == SERVICE_ID), None)
    ok = (r.status_code == 200 and svc is not None
          and svc.get("has_published_availability") is False)
    log("T4 GET /services list → svc has_published_availability == False", ok,
        f"status={r.status_code}, found={svc is not None}, hpa={svc.get('has_published_availability') if svc else None}")
except Exception as e:
    log("T4", False, str(e))

# ---------- T5 ----------
try:
    r = requests.get(f"{API}/services/{SERVICE_ID}", headers=auth(customer_tok), timeout=30)
    j = r.json()
    ok = r.status_code == 200 and j.get("has_published_availability") is False
    log("T5 GET /services/svc_demo_clinic → has_published_availability == False", ok,
        f"status={r.status_code}, hpa={j.get('has_published_availability')!r}")
except Exception as e:
    log("T5", False, str(e))

# ---------- T6 ----------
try:
    r = requests.get(f"{API}/services/{SERVICE_ID}/slots?date={target_date}",
                     headers=auth(customer_tok), timeout=30)
    j = r.json()
    ok = (r.status_code == 200 and j.get("available") is False
          and j.get("reason") == "No shifts configured for this date"
          and j.get("slots") == [])
    log("T6 GET /slots → available=False, reason match, slots==[]", ok,
        f"status={r.status_code}, available={j.get('available')}, reason={j.get('reason')!r}, slots_len={len(j.get('slots', []))}")
except Exception as e:
    log("T6", False, str(e))

# ---------- T7 ----------
try:
    r = requests.post(f"{API}/appointments",
                      json={"service_id": SERVICE_ID, "scheduled_date": target_date, "scheduled_time": "10:00"},
                      headers=auth(customer_tok), timeout=30)
    try:
        detail = r.json().get("detail", "")
    except Exception:
        detail = r.text
    ok = r.status_code == 400 and str(detail).startswith("Provider has not published availability yet.")
    log("T7 POST /appointments (scheduled) → 400 with 'Provider has not published availability yet.'", ok,
        f"status={r.status_code}, detail={detail!r}")
except Exception as e:
    log("T7", False, str(e))

# ---------- T8 ----------
try:
    r = requests.post(f"{API}/appointments",
                      json={"service_id": SERVICE_ID},
                      headers=auth(customer_tok), timeout=30)
    try:
        detail = r.json().get("detail", "")
    except Exception:
        detail = r.text
    ok = r.status_code == 400 and str(detail).startswith("Provider has not published availability yet.")
    log("T8 POST /appointments (live-queue) → 400 with 'Provider has not published availability yet.'", ok,
        f"status={r.status_code}, detail={detail!r}")
except Exception as e:
    log("T8", False, str(e))

# ---------- T9 — restore ----------
try:
    restore_body = {"shifts": orig_shifts, "date_shift_overrides": orig_overrides}
    r = requests.post(f"{API}/services/{SERVICE_ID}/availability",
                      json=restore_body, headers=auth(doctor_tok), timeout=30)
    if r.status_code != 200:
        log("T9 restore POST /availability", False, f"status={r.status_code}, body={r.text[:200]}")
    else:
        r = requests.get(f"{API}/services/{SERVICE_ID}", headers=auth(customer_tok), timeout=30)
        j = r.json()
        hpa_ok = r.status_code == 200 and j.get("has_published_availability") is True
        log("T9a GET /services/svc_demo_clinic → has_published_availability == True (restored)", hpa_ok,
            f"status={r.status_code}, hpa={j.get('has_published_availability')!r}")
        r = requests.get(f"{API}/services/{SERVICE_ID}/slots?date={target_date}",
                         headers=auth(customer_tok), timeout=30)
        j = r.json()
        slots_ok = r.status_code == 200 and j.get("available") is True and len(j.get("slots", [])) > 0
        log("T9b GET /slots after restore → available=True, slots non-empty", slots_ok,
            f"status={r.status_code}, available={j.get('available')}, slots={len(j.get('slots', []))}")
except Exception as e:
    log("T9 restore", False, str(e))

# ---------- T10 ----------
try:
    rA = requests.post(f"{API}/auth/login", json=ADMIN, timeout=30)
    rD = requests.post(f"{API}/auth/login", json=DOCTOR, timeout=30)
    rC = requests.post(f"{API}/auth/login", json=CUSTOMER, timeout=30)
    ok = rA.status_code == 200 and rD.status_code == 200 and rC.status_code == 200
    log("T10 Regression logins admin/doctor/demo", ok,
        f"admin={rA.status_code}, doctor={rD.status_code}, customer={rC.status_code}")
except Exception as e:
    log("T10", False, str(e))


print("\n" + "=" * 60)
passed = sum(1 for _, ok, _ in results if ok)
total = len(results)
print(f"RESULTS: {passed}/{total} passed")
for name, ok, _d in results:
    mark = "PASS" if ok else "FAIL"
    print(f"  [{mark}] {name}")

sys.exit(0 if passed == total else 1)
