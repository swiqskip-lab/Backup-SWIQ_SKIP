"""
Backend test: Past time slot lock-out (server-time enforcement).

Targets:
- GET /api/services/{service_id}/slots — includes `past`, `timezone`, `server_now`, `server_now_hhmm`
- POST /api/appointments — rejects past-dated scheduled bookings with 400
- Live-queue bookings unaffected
- Regression: admin/doctor/demo logins
"""

import os
import sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

FRONTEND_ENV = "/app/frontend/.env"
BASE_URL = None
with open(FRONTEND_ENV) as f:
    for line in f:
        line = line.strip()
        if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"').strip("'")
            break
if not BASE_URL:
    print("Could not determine EXPO_PUBLIC_BACKEND_URL")
    sys.exit(1)

API = BASE_URL.rstrip("/") + "/api"
print(f"Using API: {API}")

SERVICE_ID = "svc_demo_clinic"

results = []

def rec(name, ok, detail=""):
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name} {('- ' + detail) if detail else ''}")
    results.append((name, ok, detail))


def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    r.raise_for_status()
    return r.json()["access_token"]


# ---------- T6: logins ----------
try:
    admin_token = login("admin@queuelive.com", "admin123")
    rec("T6 admin login", True)
except Exception as e:
    rec("T6 admin login", False, str(e))
    admin_token = None

try:
    doctor_token = login("doctor@queuelive.com", "doctor123")
    rec("T6 doctor login", True)
except Exception as e:
    rec("T6 doctor login", False, str(e))
    doctor_token = None

try:
    customer_token = login("demo@queuelive.com", "demo123")
    rec("T6 demo login", True)
except Exception as e:
    rec("T6 demo login", False, str(e))
    customer_token = None

if customer_token is None:
    print("Cannot continue without customer token")
    sys.exit(1)

C_HDRS = {"Authorization": f"Bearer {customer_token}"}

IST = ZoneInfo("Asia/Kolkata")
now_ist = datetime.now(IST)
today_ist = now_ist.date().isoformat()
today_plus7_ist = (now_ist.date() + timedelta(days=7)).isoformat()
current_hhmm = now_ist.strftime("%H:%M")
print(f"IST now: {now_ist.isoformat()} | today={today_ist} | +7={today_plus7_ist} | hhmm={current_hhmm}")

def _minutes(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)

# ---------- T1: slots for TODAY in IST ----------
srv_hhmm = current_hhmm
try:
    r = requests.get(f"{API}/services/{SERVICE_ID}/slots",
                     params={"date": today_ist}, headers=C_HDRS, timeout=30)
    r.raise_for_status()
    data = r.json()

    tz_ok = data.get("timezone") == "Asia/Kolkata"
    rec("T1 timezone == Asia/Kolkata", tz_ok, f"got={data.get('timezone')}")

    srv_hhmm = data.get("server_now_hhmm", current_hhmm)
    try:
        diff = abs(_minutes(srv_hhmm) - _minutes(current_hhmm))
        diff = min(diff, 1440 - diff)
        hhmm_ok = diff <= 2
        rec("T1 server_now_hhmm within ±2 minutes", hhmm_ok,
            f"server={srv_hhmm} local={current_hhmm} diff={diff}min")
    except Exception as e:
        rec("T1 server_now_hhmm parseable", False, f"server_now_hhmm={srv_hhmm} err={e}")

    srv_now_iso = data.get("server_now", "")
    rec("T1 server_now ISO with tz", ("+" in srv_now_iso or "Z" in srv_now_iso) and "T" in srv_now_iso,
        f"server_now={srv_now_iso}")

    slots = data.get("slots", [])
    if not data.get("available", False):
        print(f"  NOTE: slots.available={data.get('available')} reason={data.get('reason')}")
    past_violations = []
    future_violations = []
    for s in slots:
        t = s["time"]
        past = s.get("past")
        avail = s.get("available")
        if t < srv_hhmm:
            if past is not True:
                past_violations.append(f"slot {t}: past={past} (expected True)")
            if avail is not False:
                past_violations.append(f"slot {t}: available={avail} (expected False)")
        elif t > srv_hhmm:
            if past is not False:
                future_violations.append(f"slot {t}: past={past} (expected False)")
    rec("T1 past slots correctly flagged past=True & available=False",
        len(past_violations) == 0,
        "; ".join(past_violations[:5]))
    rec("T1 future slots flagged past=False",
        len(future_violations) == 0,
        "; ".join(future_violations[:5]))
    print(f"  Total slots today: {len(slots)} | past slots count: {sum(1 for s in slots if s.get('past'))}")
except Exception as e:
    rec("T1 GET slots today IST", False, repr(e))

# ---------- T2 ----------
try:
    r = requests.get(f"{API}/services/{SERVICE_ID}/slots",
                     params={"date": today_plus7_ist}, headers=C_HDRS, timeout=30)
    r.raise_for_status()
    data2 = r.json()
    slots2 = data2.get("slots", [])
    non_past = all(s.get("past") is False for s in slots2)
    rec("T2 every slot.past == False for TODAY+7",
        non_past and len(slots2) > 0,
        f"slots_count={len(slots2)} available={data2.get('available')} reason={data2.get('reason')}")
except Exception as e:
    rec("T2 GET slots today+7 IST", False, repr(e))

# ---------- T3: Past time booking ----------
try:
    r = requests.post(f"{API}/appointments",
                      json={"service_id": SERVICE_ID,
                            "scheduled_date": today_ist,
                            "scheduled_time": "00:01"},
                      headers=C_HDRS, timeout=30)
    try:
        body = r.json()
    except Exception:
        body = {"raw": r.text}
    detail = (body or {}).get("detail", "")
    ok = r.status_code == 400 and isinstance(detail, str) and detail.startswith("This time slot has already passed.")
    rec("T3 POST /appointments past slot → 400 with spec detail",
        ok, f"status={r.status_code} detail={detail!r}")
except Exception as e:
    rec("T3 POST past slot", False, repr(e))

# ---------- T4: Future valid ----------
future_appt_id = None
try:
    r = requests.post(f"{API}/appointments",
                      json={"service_id": SERVICE_ID,
                            "scheduled_date": today_plus7_ist,
                            "scheduled_time": "10:00"},
                      headers=C_HDRS, timeout=30)
    ok = r.status_code == 200
    if ok:
        j = r.json()
        future_appt_id = j.get("appointment_id")
        rec("T4 POST future slot (TODAY+7 10:00) → 200",
            future_appt_id is not None,
            f"appt_id={future_appt_id} scheduled_date={j.get('scheduled_date')} scheduled_time={j.get('scheduled_time')}")
    else:
        try:
            detail = r.json()
        except Exception:
            detail = r.text
        rec("T4 POST future slot → 200", False, f"status={r.status_code} body={detail}")
except Exception as e:
    rec("T4 POST future slot", False, repr(e))

# ---------- T5: Live queue ----------
livequeue_appt_id = None
try:
    r = requests.post(f"{API}/appointments",
                      json={"service_id": SERVICE_ID},
                      headers=C_HDRS, timeout=30)
    if r.status_code == 200:
        j = r.json()
        livequeue_appt_id = j.get("appointment_id")
        rec("T5 POST live queue (no scheduled) → 200",
            livequeue_appt_id is not None,
            f"appt_id={livequeue_appt_id} status={j.get('status')}")
    else:
        try:
            jbody = r.json()
        except Exception:
            jbody = {"raw": r.text}
        detail_lc = str(jbody.get("detail", "")).lower()
        if r.status_code == 400 and "already in queue" in detail_lc:
            rec("T5 POST live queue — demo already in queue (acceptable signal)",
                True,
                "Live-queue path reached app-level constraint (not rejected by past-time check).")
        else:
            rec("T5 POST live queue", False, f"status={r.status_code} body={jbody}")
except Exception as e:
    rec("T5 POST live queue", False, repr(e))

# ---------- Cleanup ----------
try:
    client = MongoClient(MONGO_URL)
    dbm = client[DB_NAME]
    cleaned = 0
    if future_appt_id:
        res = dbm.appointments.delete_one({"appointment_id": future_appt_id})
        cleaned += res.deleted_count
    if livequeue_appt_id:
        res = dbm.appointments.delete_one({"appointment_id": livequeue_appt_id})
        cleaned += res.deleted_count
    print(f"Cleanup: removed {cleaned} test appointment(s).")
    client.close()
except Exception as e:
    print(f"Cleanup error: {e}")

# ---------- Summary ----------
passed = sum(1 for _, ok, _ in results if ok)
total = len(results)
print(f"\n===== {passed}/{total} PASS =====")
for name, ok, detail in results:
    if not ok:
        print(f"  FAIL: {name} - {detail}")

sys.exit(0 if passed == total else 1)
