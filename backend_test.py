"""
Subscription system + regression tests for QueueLive backend.

Base URL: pulled from frontend/.env (EXPO_PUBLIC_BACKEND_URL).
All backend routes are prefixed with /api.
"""
import os
import re
import sys
import json
import time
import uuid
import requests
from datetime import datetime, timezone, timedelta

# ------- Base URL -------
BASE = None
try:
    with open("/app/frontend/.env") as f:
        for line in f:
            m = re.match(r"\s*EXPO_PUBLIC_BACKEND_URL\s*=\s*(.*)", line.strip())
            if m:
                BASE = m.group(1).strip().strip('"').strip("'")
                break
except Exception:
    pass
if not BASE:
    BASE = "https://wait-status-live.preview.emergentagent.com"

API = BASE.rstrip("/") + "/api"
print(f"Target API: {API}\n")

ADMIN = ("admin@queuelive.com", "admin123")
DOCTOR = ("doctor@queuelive.com", "doctor123")
STYLIST = ("stylist@queuelive.com", "stylist123")
CUSTOMER = ("demo@queuelive.com", "demo123")

results = []

def log(name, ok, detail=""):
    results.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" -- {detail}" if detail else ""))


def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=20)
    if r.status_code != 200:
        raise RuntimeError(f"login failed {email}: {r.status_code} {r.text}")
    return r.json()["access_token"]


def auth(tok):
    return {"Authorization": f"Bearer {tok}"}


# ======== Mongo direct (for A12 & setup) ========
from pymongo import MongoClient
MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME")
for key in ("MONGO_URL", "DB_NAME"):
    if not os.environ.get(key):
        try:
            with open("/app/backend/.env") as f:
                for line in f:
                    m = re.match(rf"\s*{key}\s*=\s*(.*)", line.strip())
                    if m:
                        val = m.group(1).strip().strip('"').strip("'")
                        if key == "MONGO_URL":
                            MONGO_URL = val
                        else:
                            DB_NAME = val
                        break
        except Exception:
            pass
if not DB_NAME:
    DB_NAME = "test_database"
mongo = MongoClient(MONGO_URL)
db = mongo[DB_NAME]

admin_tok = login(*ADMIN)
doctor_tok = login(*DOCTOR)
stylist_tok = login(*STYLIST)
customer_tok = login(*CUSTOMER)

def me(tok):
    r = requests.get(f"{API}/auth/me", headers=auth(tok), timeout=20)
    r.raise_for_status()
    return r.json()

doctor_me = me(doctor_tok)
stylist_me = me(stylist_tok)
customer_me = me(customer_tok)
admin_me = me(admin_tok)
print(f"Doctor service_id: {doctor_me.get('service_id')}")
print(f"Stylist service_id: {stylist_me.get('service_id')}\n")

DOCTOR_SVC = doctor_me.get("service_id") or "svc_demo_clinic"
STYLIST_SVC = stylist_me.get("service_id") or "svc_demo_salon"

# =====================================================================
# PART A — Subscription System
# =====================================================================
print("="*70); print("PART A — SUBSCRIPTION SYSTEM"); print("="*70)

# A.1
try:
    r = requests.get(f"{API}/admin/subscription/config", headers=auth(admin_tok), timeout=20)
    ok = r.status_code == 200
    cfg = r.json() if ok else {}
    required_keys = {"enabled", "plans", "free_trial_days", "bank_details", "payment_mode"}
    has_all = required_keys.issubset(set(cfg.keys())) if ok else False
    plans = cfg.get("plans", {}) if ok else {}
    has_3_plans = {"monthly", "quarterly", "yearly"}.issubset(plans.keys())
    log("A1. GET /admin/subscription/config returns full shape",
        ok and has_all and has_3_plans,
        f"status={r.status_code}, keys={sorted(cfg.keys()) if ok else 'N/A'}, plans={list(plans.keys())}")
except Exception as e:
    log("A1. GET /admin/subscription/config returns full shape", False, str(e))

# A.2
try:
    body = {
        "enabled": True,
        "free_trial_days": 7,
        "plans": {
            "monthly":   {"price": 599, "discount_pct": 0,  "enabled": True},
            "quarterly": {"price": 1599, "discount_pct": 10, "enabled": True},
            "yearly":    {"price": 5999, "discount_pct": 20, "enabled": True},
        },
        "bank_details": {
            "account_name": "QueueLive Pvt Ltd",
            "account_number": "1234567890",
            "ifsc": "HDFC0001234",
            "bank_name": "HDFC Bank",
            "upi_id": "queuelive@hdfcbank",
        },
    }
    r = requests.put(f"{API}/admin/subscription/config", headers=auth(admin_tok), json=body, timeout=20)
    ok = r.status_code == 200
    p = r.json() if ok else {}
    checks = [
        p.get("enabled") is True,
        p.get("free_trial_days") == 7,
        p.get("plans", {}).get("monthly", {}).get("price") == 599,
        p.get("bank_details", {}).get("upi_id") == "queuelive@hdfcbank",
    ]
    log("A2. PUT /admin/subscription/config persists enabled/trial/prices/upi",
        ok and all(checks),
        f"status={r.status_code}, checks={checks}")
except Exception as e:
    log("A2. PUT /admin/subscription/config persists enabled/trial/prices/upi", False, str(e))

# A.3
try:
    r = requests.put(f"{API}/admin/subscription/config",
                     headers=auth(doctor_tok), json={"free_trial_days": 30}, timeout=20)
    log("A3. Non-admin PUT /admin/subscription/config → 403",
        r.status_code == 403, f"status={r.status_code}")
except Exception as e:
    log("A3. Non-admin PUT /admin/subscription/config → 403", False, str(e))

# Clean subscriptions and promo code for determinism
db.subscriptions.delete_many({"user_id": {"$in": [doctor_me.get("user_id"), stylist_me.get("user_id")]}})
db.promo_codes.delete_many({"code": "TEST50"})
print("[info] cleaned existing subscriptions for doctor/stylist and TEST50 promo\n")

# A.4a
try:
    r = requests.get(f"{API}/subscription/mine", headers=auth(doctor_tok), timeout=20)
    body = r.json() if r.status_code == 200 else {}
    ok = (r.status_code == 200 and body.get("applicable") is True
          and body.get("subscription", {}).get("status") == "trial"
          and body.get("subscription", {}).get("days_left", 0) > 0)
    log("A4a. Doctor(staff) /subscription/mine → applicable, auto-trial, days_left>0",
        ok,
        f"status={r.status_code}, applicable={body.get('applicable')}, "
        f"sub.status={body.get('subscription',{}).get('status')}, "
        f"days_left={body.get('subscription',{}).get('days_left')}")
except Exception as e:
    log("A4a. Doctor staff subscription.mine", False, str(e))

# A.4b
try:
    r = requests.get(f"{API}/subscription/mine", headers=auth(customer_tok), timeout=20)
    body = r.json() if r.status_code == 200 else {}
    log("A4b. Customer /subscription/mine → applicable:false",
        r.status_code == 200 and body.get("applicable") is False,
        f"status={r.status_code}, body={body}")
except Exception as e:
    log("A4b. Customer subscription.mine", False, str(e))

def days_between(iso_str, ref=None):
    ref = ref or datetime.now(timezone.utc)
    try:
        dt = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
    except Exception:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return (dt - ref).total_seconds() / 86400.0

# A.5a monthly
try:
    r = requests.post(f"{API}/subscription/subscribe",
                      headers=auth(doctor_tok), json={"plan": "monthly"}, timeout=20)
    body = r.json() if r.status_code == 200 else {}
    d = days_between(body.get("expires_at", ""))
    ok = r.status_code == 200 and body.get("ok") is True and body.get("payment") and d is not None and 29.0 <= d <= 30.5
    log("A5a. Subscribe monthly → active, expires_at ~30 days", ok,
        f"status={r.status_code}, days={d}, payment={bool(body.get('payment'))}")
    r2 = requests.get(f"{API}/subscription/mine", headers=auth(doctor_tok), timeout=20)
    b2 = r2.json() if r2.status_code == 200 else {}
    ok2 = (b2.get("subscription", {}).get("status") == "active" and
           b2.get("subscription", {}).get("plan") == "monthly")
    log("A5b. After subscribe monthly, /subscription/mine shows active, monthly",
        ok2, f"status={b2.get('subscription',{}).get('status')}, plan={b2.get('subscription',{}).get('plan')}")
except Exception as e:
    log("A5. Subscribe monthly", False, str(e))

# A.5c quarterly
try:
    r = requests.post(f"{API}/subscription/subscribe",
                      headers=auth(stylist_tok), json={"plan": "quarterly"}, timeout=20)
    body = r.json() if r.status_code == 200 else {}
    d = days_between(body.get("expires_at", ""))
    ok = r.status_code == 200 and d is not None and 89.0 <= d <= 90.5
    log("A5c. Subscribe quarterly (stylist) → ~90 days", ok, f"status={r.status_code}, days={d}")
except Exception as e:
    log("A5c. Subscribe quarterly", False, str(e))

# A.5d yearly
try:
    r = requests.post(f"{API}/subscription/subscribe",
                      headers=auth(stylist_tok), json={"plan": "yearly"}, timeout=20)
    body = r.json() if r.status_code == 200 else {}
    d = days_between(body.get("expires_at", ""))
    ok = r.status_code == 200 and d is not None and 364.0 <= d <= 366.0
    log("A5d. Subscribe yearly (stylist) → ~365 days", ok, f"status={r.status_code}, days={d}")
except Exception as e:
    log("A5d. Subscribe yearly", False, str(e))

# A.6 Re-subscribe when already active — succeeds
try:
    r1 = requests.get(f"{API}/subscription/mine", headers=auth(doctor_tok), timeout=20)
    before_exp = r1.json().get("subscription", {}).get("expires_at")
    r = requests.post(f"{API}/subscription/subscribe",
                      headers=auth(doctor_tok), json={"plan": "monthly"}, timeout=20)
    body = r.json() if r.status_code == 200 else {}
    after_exp = body.get("expires_at")
    ok = r.status_code == 200 and body.get("ok") is True and after_exp
    log("A6. Re-subscribe while active succeeds (sets new expires_at)", ok,
        f"status={r.status_code}, before={before_exp}, after={after_exp}")
except Exception as e:
    log("A6. Re-subscribe", False, str(e))

# A.7 Promo flow
try:
    rc = requests.post(f"{API}/admin/promos", headers=auth(admin_tok),
                       json={"code": "TEST50", "discount_pct": 50, "max_uses": 5}, timeout=20)
    ok_create = rc.status_code == 200
    created = rc.json() if ok_create else {}
    log("A7a. Admin POST /admin/promos (TEST50, 50%, max_uses=5) → 200",
        ok_create and created.get("uses_count") == 0,
        f"status={rc.status_code}, uses_count={created.get('uses_count')}")

    rsub = requests.post(f"{API}/subscription/subscribe",
                        headers=auth(stylist_tok),
                        json={"plan": "monthly", "promo_code": "TEST50"}, timeout=20)
    body = rsub.json() if rsub.status_code == 200 else {}
    # base 599, plan disc 0, promo 50 → 299.5
    expected = 599 * (1 - 0/100) * 0.5
    amount = body.get("payment", {}).get("amount") if body.get("payment") else None
    ok_amt = rsub.status_code == 200 and amount is not None and abs(amount - expected) < 0.01
    log(f"A7b. Subscribe monthly w/ TEST50 → amount == {expected}", ok_amt,
        f"status={rsub.status_code}, amount={amount}")

    rlist = requests.get(f"{API}/admin/promos", headers=auth(admin_tok), timeout=20)
    promos = rlist.json() if rlist.status_code == 200 else []
    p = next((x for x in promos if x.get("code") == "TEST50"), None)
    ok_uses = bool(p) and p.get("uses_count") == 1
    log("A7c. Promo TEST50 uses_count incremented to 1 (max_uses=5)", ok_uses,
        f"uses_count={p.get('uses_count') if p else 'missing'}")
except Exception as e:
    log("A7. Promo flow", False, str(e))

# A.8
try:
    r = requests.post(f"{API}/subscription/validate-promo",
                      headers=auth(doctor_tok),
                      json={"code": "NO_SUCH_PROMO", "plan": "monthly"}, timeout=20)
    log("A8. /subscription/validate-promo invalid code → 400",
        r.status_code == 400, f"status={r.status_code}, body={r.text[:120]}")
except Exception as e:
    log("A8. validate-promo invalid", False, str(e))

# A.9
try:
    r1 = requests.delete(f"{API}/admin/promos/TEST50", headers=auth(doctor_tok), timeout=20)
    ok1 = r1.status_code == 403
    r2 = requests.delete(f"{API}/admin/promos/TEST50", headers=auth(admin_tok), timeout=20)
    ok2 = r2.status_code == 200
    log("A9. Non-admin DELETE promo → 403 & admin DELETE → 200",
        ok1 and ok2, f"nonadmin={r1.status_code}, admin={r2.status_code}")
except Exception as e:
    log("A9. DELETE promo", False, str(e))

# A.10 Extend
try:
    r_all = requests.get(f"{API}/admin/subscriptions", headers=auth(admin_tok), timeout=20)
    subs = r_all.json() if r_all.status_code == 200 else []
    doc_sub = next((s for s in subs if s.get("user_id") == doctor_me.get("user_id")), None)
    before_exp = doc_sub.get("expires_at") if doc_sub else None
    sub_id = doc_sub.get("subscription_id") if doc_sub else None
    r = requests.post(f"{API}/admin/subscriptions/{sub_id}/extend",
                      headers=auth(admin_tok), json={"days": 14}, timeout=20)
    ok1 = r.status_code == 200
    r_all2 = requests.get(f"{API}/admin/subscriptions", headers=auth(admin_tok), timeout=20)
    doc_sub2 = next((s for s in r_all2.json() if s.get("subscription_id") == sub_id), None)
    after_exp = doc_sub2.get("expires_at") if doc_sub2 else None
    def _parse(s):
        if not s: return None
        try:
            dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
            if dt.tzinfo is None: dt = dt.replace(tzinfo=timezone.utc)
            return dt
        except Exception:
            return None
    b = _parse(before_exp); a = _parse(after_exp)
    delta_days = (a - b).total_seconds()/86400 if a and b else None
    ok2 = delta_days is not None and 13.5 <= delta_days <= 14.5
    log("A10. POST /admin/subscriptions/{id}/extend days=14 extends by ~14d",
        ok1 and ok2, f"status={r.status_code}, delta_days={delta_days}")
except Exception as e:
    log("A10. extend subscription", False, str(e))

# A.11 Master toggle OFF
try:
    r = requests.put(f"{API}/admin/subscription/config",
                     headers=auth(admin_tok), json={"enabled": False}, timeout=20)
    ok_put = r.status_code == 200 and r.json().get("enabled") is False
    r2 = requests.get(f"{API}/subscription/mine", headers=auth(doctor_tok), timeout=20)
    body = r2.json() if r2.status_code == 200 else {}
    ok_mine_off = (r2.status_code == 200 and body.get("applicable") is True
                   and body.get("enabled") is False)
    db.services.update_one({"service_id": DOCTOR_SVC}, {"$set": {"status": "running"}})
    r3 = requests.get(f"{API}/services/{DOCTOR_SVC}", headers=auth(doctor_tok), timeout=20)
    svc = r3.json() if r3.status_code == 200 else {}
    ok_service_open = r3.status_code == 200 and svc.get("status") == "running"
    log("A11. Toggle OFF: /mine.enabled=false & service stays running (no enforcement)",
        ok_put and ok_mine_off and ok_service_open,
        f"put_ok={ok_put}, mine.enabled={body.get('enabled')}, service.status={svc.get('status')}")
except Exception as e:
    log("A11. Master toggle OFF", False, str(e))

# A.12 Master toggle ON + expired sub → auto-close; re-subscribe → running
try:
    rput = requests.put(f"{API}/admin/subscription/config",
                        headers=auth(admin_tok), json={"enabled": True}, timeout=20)
    assert rput.status_code == 200 and rput.json().get("enabled") is True

    db.subscriptions.update_one({"user_id": doctor_me.get("user_id")},
                                {"$set": {"status": "expired"}})
    db.services.update_one({"service_id": DOCTOR_SVC}, {"$set": {"status": "running"}})

    r3 = requests.get(f"{API}/services/{DOCTOR_SVC}", headers=auth(doctor_tok), timeout=20)
    r3b = requests.get(f"{API}/services/{DOCTOR_SVC}", headers=auth(doctor_tok), timeout=20)
    svc_after = r3b.json() if r3b.status_code == 200 else {}
    ok_closed = svc_after.get("status") == "closed"
    log("A12a. Master ON + expired sub → GET /services/{id} closes service (closed)",
        ok_closed, f"after={svc_after.get('status')}")

    rsub = requests.post(f"{API}/subscription/subscribe",
                         headers=auth(doctor_tok), json={"plan": "monthly"}, timeout=20)
    ok_sub = rsub.status_code == 200
    r4 = requests.get(f"{API}/services/{DOCTOR_SVC}", headers=auth(doctor_tok), timeout=20)
    svc2 = r4.json() if r4.status_code == 200 else {}
    ok_open = svc2.get("status") == "running"
    log("A12b. After subscribe, service.status == running",
        ok_sub and ok_open, f"sub_status={rsub.status_code}, svc.status={svc2.get('status')}")
except Exception as e:
    log("A12. auto-close + reopen", False, str(e))

# =====================================================================
# PART B — Regression
# =====================================================================
print(); print("="*70); print("PART B — REGRESSION"); print("="*70)

# B.1 Book appointment
try:
    def find_slot():
        today = datetime.now(timezone.utc).date()
        for i in range(2, 30):
            d = today + timedelta(days=i)
            date_str = d.isoformat()
            r = requests.get(f"{API}/services/{DOCTOR_SVC}/slots",
                             headers=auth(customer_tok), params={"date": date_str}, timeout=20)
            if r.status_code == 200:
                body = r.json()
                if body.get("available"):
                    av = [s for s in body.get("slots", []) if s.get("available") and not s.get("booked")]
                    if av:
                        return date_str, av[0]["time"]
        return None, None
    date_str, slot_time = find_slot()
    if date_str:
        r = requests.post(f"{API}/appointments",
                          headers=auth(customer_tok),
                          json={"service_id": DOCTOR_SVC,
                                "scheduled_date": date_str,
                                "scheduled_time": slot_time}, timeout=20)
        ok = r.status_code == 200 and r.json().get("status") in ("scheduled", "waiting")
        appt_id = r.json().get("appointment_id") if ok else None
        log("B1. Customer books appointment → 200",
            ok, f"status={r.status_code}, date={date_str} time={slot_time}, appt={appt_id}")
        if appt_id:
            requests.post(f"{API}/appointments/{appt_id}/cancel",
                          headers=auth(customer_tok), timeout=20)
    else:
        log("B1. Customer book appointment", False, "no available slot within 30 days")
except Exception as e:
    log("B1. Book appointment", False, str(e))

# B.2 QR lookup
try:
    r = requests.get(f"{API}/services/{DOCTOR_SVC}", headers=auth(customer_tok), timeout=20)
    code = r.json().get("client_code") if r.status_code == 200 else None
    if code:
        r2 = requests.get(f"{API}/services/by-code/{code}", headers=auth(customer_tok), timeout=20)
        body = r2.json() if r2.status_code == 200 else {}
        log("B2. /services/by-code/{code} returns correct service",
            r2.status_code == 200 and body.get("service_id") == DOCTOR_SVC,
            f"status={r2.status_code}, svc_id={body.get('service_id')}")
    else:
        log("B2. /services/by-code/{code}", False, "no client_code on service")
except Exception as e:
    log("B2. by-code lookup", False, str(e))

# B.3 slots with date_shift_overrides + unavailable_slots
try:
    r0 = requests.get(f"{API}/services/{DOCTOR_SVC}", headers=auth(doctor_tok), timeout=20)
    orig = r0.json()
    test_date = (datetime.now(timezone.utc).date() + timedelta(days=8)).isoformat()
    payload = {
        "shifts": orig.get("shifts") or [{"label": "Full day", "start": "09:00", "end": "17:00", "enabled": True}],
        "slot_minutes": orig.get("slot_minutes", 15),
        "date_shift_overrides": {
            test_date: [{"label": "Short", "start": "10:00", "end": "11:00", "enabled": True}]
        },
        "unavailable_slots": {test_date: ["10:15"]},
        "unavailable_dates": orig.get("unavailable_dates", []),
    }
    r = requests.post(f"{API}/services/{DOCTOR_SVC}/availability",
                      headers=auth(doctor_tok), json=payload, timeout=20)
    ok_put = r.status_code == 200
    rs = requests.get(f"{API}/services/{DOCTOR_SVC}/slots",
                      headers=auth(customer_tok), params={"date": test_date}, timeout=20)
    body = rs.json() if rs.status_code == 200 else {}
    times = [s["time"] for s in body.get("slots", [])]
    only_window = len(times) > 0 and all(t in ["10:00", "10:15", "10:30", "10:45"] for t in times)
    has_blocked_1015 = any((s["time"] == "10:15" and s.get("blocked")) for s in body.get("slots", []))
    log("B3. /slots honors date_shift_overrides & unavailable_slots",
        ok_put and only_window and has_blocked_1015,
        f"put={r.status_code}, times={times}, blocked_10:15={has_blocked_1015}")
except Exception as e:
    log("B3. slots overrides", False, str(e))

# B.4 Admin endpoints
try:
    r1 = requests.get(f"{API}/admin/stats", headers=auth(admin_tok), timeout=20)
    ok1 = r1.status_code == 200 and all(k in r1.json() for k in ("users", "services", "appointments"))
    r2 = requests.get(f"{API}/admin/clients/{DOCTOR_SVC}/overview", headers=auth(admin_tok), timeout=20)
    ok2 = r2.status_code == 200 and "totals" in r2.json() and "today" in r2.json()
    r3 = requests.get(f"{API}/admin/clients/{DOCTOR_SVC}/timeline?days=7", headers=auth(admin_tok), timeout=20)
    body3 = r3.json() if r3.status_code == 200 else []
    ok3 = r3.status_code == 200 and isinstance(body3, list) and len(body3) == 7
    log("B4. admin /stats, overview, timeline?days=7 all 200 + shape",
        ok1 and ok2 and ok3,
        f"stats={r1.status_code}, overview={r2.status_code}, timeline={r3.status_code}(len={len(body3) if isinstance(body3,list) else 'N/A'})")
except Exception as e:
    log("B4. admin endpoints", False, str(e))

# B.5 availability persistence
try:
    rg = requests.get(f"{API}/services/{DOCTOR_SVC}", headers=auth(doctor_tok), timeout=20)
    svc_cur = rg.json()
    has_override = isinstance(svc_cur.get("date_shift_overrides"), dict) and len(svc_cur["date_shift_overrides"]) > 0
    has_unavail_slots = isinstance(svc_cur.get("unavailable_slots"), dict) and len(svc_cur["unavailable_slots"]) > 0
    log("B5. /availability persists date_shift_overrides + unavailable_slots",
        has_override and has_unavail_slots,
        f"overrides={list((svc_cur.get('date_shift_overrides') or {}).keys())}, "
        f"unavail_slots={list((svc_cur.get('unavailable_slots') or {}).keys())}")
except Exception as e:
    log("B5. availability persistence", False, str(e))

# B.6 require_owner_or_admin blocks assistant
try:
    nurse_email = "nurse_test_subs@queuelive.com"
    db.users.delete_many({"email": nurse_email})
    rc = requests.post(f"{API}/admin/users", headers=auth(admin_tok),
                       json={"email": nurse_email, "password": "nurse1234",
                             "name": "Nurse Test", "role": "staff",
                             "staff_role": "assistant", "service_id": DOCTOR_SVC}, timeout=20)
    ok_create = rc.status_code == 200
    if ok_create:
        nurse_tok = login(nurse_email, "nurse1234")
        r = requests.post(f"{API}/services/{DOCTOR_SVC}/availability",
                          headers=auth(nurse_tok), json={"name": "HackedName"}, timeout=20)
        ok_blocked = r.status_code == 403
        log("B6. require_owner_or_admin blocks assistant updating /availability (403)",
            ok_blocked, f"status={r.status_code}, detail={r.text[:120]}")
        nurse_id = rc.json().get("user_id")
        if nurse_id:
            requests.delete(f"{API}/admin/users/{nurse_id}", headers=auth(admin_tok), timeout=20)
    else:
        log("B6. require_owner_or_admin blocks assistant", False,
            f"could not create nurse: {rc.status_code}, {rc.text[:120]}")
except Exception as e:
    log("B6. require_owner_or_admin", False, str(e))

# Cleanup: remove test overrides from availability
try:
    requests.post(f"{API}/services/{DOCTOR_SVC}/availability",
                  headers=auth(doctor_tok),
                  json={"date_shift_overrides": {}, "unavailable_slots": {}},
                  timeout=20)
except Exception:
    pass

# FINAL — reset enabled=false
try:
    r = requests.put(f"{API}/admin/subscription/config",
                     headers=auth(admin_tok), json={"enabled": False}, timeout=20)
    ok = r.status_code == 200 and r.json().get("enabled") is False
    log("FINAL. Reset subscription config enabled=false", ok,
        f"status={r.status_code}, enabled={r.json().get('enabled')}")
    db.services.update_one({"service_id": DOCTOR_SVC}, {"$set": {"status": "running"}})
    db.services.update_one({"service_id": STYLIST_SVC}, {"$set": {"status": "running"}})
except Exception as e:
    log("FINAL. Reset subscription config enabled=false", False, str(e))

# Summary
print(); print("="*70)
passed = sum(1 for _, ok, _ in results if ok)
total = len(results)
print(f"SUMMARY: {passed}/{total} PASS")
for name, ok, detail in results:
    if not ok:
        print(f"  FAIL  {name}  -- {detail}")
sys.exit(0 if passed == total else 1)
