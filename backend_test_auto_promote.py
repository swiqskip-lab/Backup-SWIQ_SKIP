"""
Backend test — Auto-promotion of scheduled→waiting on snapshot + call_next.

Covers:
  T0 setup (log in admin/doctor/customer, ensure svc_demo_clinic has a shift covering current IST time)
  T1 insert scheduled appointment at (TODAY_IST, HH:MM 1 min ago) directly in Mongo
  T2 GET /api/services/svc_demo_clinic/queue -> expect T1's appt promoted to "waiting" (verify in DB + snapshot.queue)
  T3 POST /api/services/svc_demo_clinic/call-next as doctor -> expect T1's appt as served; snapshot.now_serving.appointment_id matches
  T4 cleanup (delete the inserted appointment, restore service shifts)
"""
import os
import sys
import uuid
import json
import asyncio
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo

import requests
from pymongo import MongoClient

BASE = "https://wait-status-live.preview.emergentagent.com/api"
MONGO_URL = "mongodb://localhost:27017"
DB_NAME = "test_database"
SERVICE_ID = "svc_demo_clinic"

CREDS = {
    "admin":    ("admin@queuelive.com",  "admin123"),
    "doctor":   ("doctor@queuelive.com", "doctor123"),
    "customer": ("demo@queuelive.com",   "demo123"),
}

FAILS = []
PASSES = []

def ok(msg): PASSES.append(msg); print(f"  PASS  {msg}")
def fail(msg): FAILS.append(msg); print(f"  FAIL  {msg}")

def login(email, password):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": password}, timeout=20)
    if r.status_code != 200:
        raise RuntimeError(f"login {email} failed {r.status_code}: {r.text}")
    return r.json()["access_token"], r.json()["user"]

def auth_hdr(tok): return {"Authorization": f"Bearer {tok}"}


def main():
    print("=" * 72)
    print("Auto-promote scheduled→waiting test")
    print("=" * 72)

    # ---- T0 login ----
    print("\n[T0] Login all 3 roles")
    admin_tok,  admin_u  = login(*CREDS["admin"])
    doctor_tok, doctor_u = login(*CREDS["doctor"])
    cust_tok,   cust_u   = login(*CREDS["customer"])
    ok("admin/doctor/customer login → 200")

    # ---- T0 snapshot original service config (to restore later) ----
    mongo = MongoClient(MONGO_URL)
    db = mongo[DB_NAME]
    svc_before = db.services.find_one({"service_id": SERVICE_ID})
    if not svc_before:
        fail(f"Service {SERVICE_ID} missing from DB — cannot continue"); return
    orig_shifts = svc_before.get("shifts") or []
    orig_date_overrides = svc_before.get("date_shift_overrides") or {}
    print(f"  original shifts: {json.dumps(orig_shifts)}")

    # ---- T0 compute IST now and set a shift covering 00:00-23:59 ----
    tz = ZoneInfo("Asia/Kolkata")
    now_local = datetime.now(timezone.utc).astimezone(tz)
    today_iso = now_local.strftime("%Y-%m-%d")
    # slot time = 1 min ago (guarantees past but still covered if shift is 00:00-23:59)
    past_slot_dt = now_local - timedelta(minutes=1)
    past_slot_hhmm = past_slot_dt.strftime("%H:%M")
    print(f"  IST now={now_local.isoformat()}  today={today_iso}  past_slot={past_slot_hhmm}")

    # push a permissive shift
    r = requests.post(
        f"{BASE}/services/{SERVICE_ID}/availability",
        headers=auth_hdr(doctor_tok),
        json={"shifts": [{"label": "Test", "start": "00:00", "end": "23:59", "enabled": True}]},
        timeout=20,
    )
    if r.status_code == 200:
        ok("POST /availability shifts=[00:00-23:59] → 200")
    else:
        fail(f"POST /availability failed {r.status_code}: {r.text}")
        # attempt to continue anyway
    # also clear unavailable_dates just in case today is in there
    if today_iso in (svc_before.get("unavailable_dates") or []):
        db.services.update_one(
            {"service_id": SERVICE_ID},
            {"$pull": {"unavailable_dates": today_iso}},
        )
        print(f"  cleared today {today_iso} from unavailable_dates")

    # ---- T1 insert scheduled appointment DIRECTLY in Mongo (bypass past-slot guard) ----
    print("\n[T1] Direct-insert a scheduled appointment in the past")
    # next queue number = count of appts today for this service + 1
    today_start_utc = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    today_count = db.appointments.count_documents({
        "service_id": SERVICE_ID,
        "booked_at": {"$gte": today_start_utc},
    })
    appt_id = f"appt_autopromo_{uuid.uuid4().hex[:8]}"
    # Use a very old booked_at so once promoted to "waiting", our appt sorts to
    # the top (call-next picks oldest booked_at). This guarantees it is #1 in
    # the queue even though other legacy waiting/serving appts exist in the DB.
    ancient = datetime(2000, 1, 1, tzinfo=timezone.utc)
    doc = {
        "appointment_id": appt_id,
        "service_id": SERVICE_ID,
        "user_id": cust_u["user_id"],
        "user_name": cust_u.get("name") or "Demo Customer",
        "user_phone": cust_u.get("phone") or "",
        "status": "scheduled",
        "position": 0,
        "queue_number": today_count + 1,
        "scheduled_date": today_iso,
        "scheduled_time": past_slot_hhmm,
        "booked_at": ancient,
        "started_at": None,
        "finished_at": None,
    }
    db.appointments.insert_one(doc.copy())
    inserted = db.appointments.find_one({"appointment_id": appt_id}, {"_id": 0, "status": 1})
    if inserted and inserted.get("status") == "scheduled":
        ok(f"Inserted scheduled appt {appt_id} at {today_iso} {past_slot_hhmm}")
    else:
        fail("Insert failed / status wrong"); return

    # ---- Precondition: no other serving/waiting for this appt's customer for same service ----
    # (Safety — remove any lingering active appt for demo customer on this service except ours)
    db.appointments.update_many(
        {
            "service_id": SERVICE_ID,
            "user_id": cust_u["user_id"],
            "status": {"$in": ["waiting", "serving"]},
            "appointment_id": {"$ne": appt_id},
        },
        {"$set": {"status": "cancelled", "cancelled_by": "cleanup"}},
    )
    # Also finish any serving from previous tests so call-next picks our appt clean
    db.appointments.update_many(
        {"service_id": SERVICE_ID, "status": "serving"},
        {"$set": {"status": "done", "finished_at": datetime.now(timezone.utc)}},
    )

    try:
        # ---- T2 snapshot promotes it ----
        print("\n[T2] GET /services/{id}/queue — expect auto-promotion")
        r = requests.get(f"{BASE}/services/{SERVICE_ID}/queue", timeout=20)
        if r.status_code != 200:
            fail(f"GET /queue -> {r.status_code}: {r.text}")
        else:
            snap = r.json()
            ok("GET /queue → 200")
            # verify DB: status now == waiting
            db_doc = db.appointments.find_one({"appointment_id": appt_id}, {"_id": 0, "status": 1})
            if db_doc and db_doc.get("status") == "waiting":
                ok(f"DB: appointment status promoted scheduled → waiting")
            else:
                fail(f"DB: expected status=waiting, got {db_doc}")
            # verify snapshot.queue contains our appt
            found = None
            for a in snap.get("queue", []):
                if a.get("appointment_id") == appt_id:
                    found = a; break
            if found:
                ok(f"snapshot.queue contains our appt (position={found.get('position')}, status={found.get('status')})")
                # position should be 1 (we cancelled any other waiting)
                if found.get("status") == "waiting":
                    ok("snapshot: appt status == waiting")
                else:
                    fail(f"snapshot: expected status=waiting, got {found.get('status')}")
            else:
                fail("snapshot.queue does NOT contain our promoted appt")

        # ---- T3 call_next picks auto-promoted scheduled ----
        print("\n[T3] POST /services/{id}/call-next — expect our appt served")
        r = requests.post(f"{BASE}/services/{SERVICE_ID}/call-next", headers=auth_hdr(doctor_tok), timeout=20)
        if r.status_code != 200:
            fail(f"call-next -> {r.status_code}: {r.text}")
        else:
            res = r.json()
            nxt = res.get("next")
            if nxt and nxt.get("appointment_id") == appt_id:
                ok(f"call-next served our appt ({appt_id})")
            else:
                fail(f"call-next returned next={nxt} (expected {appt_id})")
            # DB: status == serving
            db_doc = db.appointments.find_one({"appointment_id": appt_id}, {"_id": 0, "status": 1})
            if db_doc and db_doc.get("status") == "serving":
                ok("DB: appointment status now serving")
            else:
                fail(f"DB: expected status=serving, got {db_doc}")

        # snapshot after call-next
        r = requests.get(f"{BASE}/services/{SERVICE_ID}/queue", timeout=20)
        if r.status_code == 200:
            snap = r.json()
            ns = snap.get("now_serving")
            if ns and ns.get("appointment_id") == appt_id:
                ok("snapshot.now_serving.appointment_id == our appt")
            else:
                fail(f"snapshot.now_serving mismatch: got {ns}")
        else:
            fail(f"GET /queue after call-next -> {r.status_code}")

    finally:
        # ---- T4 cleanup ----
        print("\n[T4] Cleanup")
        res = db.appointments.delete_one({"appointment_id": appt_id})
        print(f"  deleted test appt (deleted_count={res.deleted_count})")
        # restore original shifts
        db.services.update_one(
            {"service_id": SERVICE_ID},
            {"$set": {"shifts": orig_shifts, "date_shift_overrides": orig_date_overrides}},
        )
        print(f"  restored original shifts ({len(orig_shifts)})")

        # regression logins still work
        try:
            login(*CREDS["admin"]);    ok("admin login still 200")
            login(*CREDS["doctor"]);   ok("doctor login still 200")
            login(*CREDS["customer"]); ok("customer login still 200")
        except Exception as e:
            fail(f"regression login failed: {e}")

    # ---- Summary ----
    print("\n" + "=" * 72)
    print(f"PASSED: {len(PASSES)}   FAILED: {len(FAILS)}")
    print("=" * 72)
    if FAILS:
        for f in FAILS:
            print("  ✗", f)
        sys.exit(1)
    print("All auto-promote assertions PASS.")
    sys.exit(0)


if __name__ == "__main__":
    main()
