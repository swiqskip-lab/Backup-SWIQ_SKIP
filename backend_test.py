"""Backend tests for:
1) GET /api/server/time
2) POST /api/services/{id}/availability reconcile (unavailable_dates vs date_shift_overrides)
3) Regression: slots and logins
"""
import sys
import requests
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
import re as _re

BASE = "https://wait-status-live.preview.emergentagent.com/api"

PASS = []
FAIL = []

def ok(name, cond, info=""):
    if cond:
        PASS.append(name)
        print(f"[PASS] {name}  {info}")
    else:
        FAIL.append(f"{name}  {info}")
        print(f"[FAIL] {name}  {info}")

def login(email, password):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": password}, timeout=20)
    r.raise_for_status()
    return r.json()["access_token"]

# ---------- T1 ----------
print("\n--- T1: GET /api/server/time (default Asia/Kolkata) ---")
r = requests.get(f"{BASE}/server/time", timeout=15)
ok("T1.status_200", r.status_code == 200, f"got {r.status_code}")
body = r.json() if r.status_code == 200 else {}
print("  body:", body)
ok("T1.has_keys", all(k in body for k in ["utc","local","today_iso","now_hhmm","timezone"]),
   f"keys={list(body.keys())}")
ok("T1.utc_has_offset", "+00:00" in (body.get("utc") or ""), f"utc={body.get('utc')}")
ok("T1.local_has_ist_offset", "+05:30" in (body.get("local") or ""), f"local={body.get('local')}")
ok("T1.today_iso_format", bool(_re.fullmatch(r"\d{4}-\d{2}-\d{2}", body.get("today_iso") or "")),
   f"today_iso={body.get('today_iso')}")
ok("T1.now_hhmm_format", bool(_re.fullmatch(r"\d{2}:\d{2}", body.get("now_hhmm") or "")),
   f"now_hhmm={body.get('now_hhmm')}")
ok("T1.tz_kolkata", body.get("timezone") == "Asia/Kolkata", f"tz={body.get('timezone')}")

expected_today_ist = datetime.now(timezone.utc).astimezone(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d")
ok("T1.today_iso_matches_ist", body.get("today_iso") == expected_today_ist,
   f"server={body.get('today_iso')} vs expected={expected_today_ist}")

# ---------- T2 ----------
print("\n--- T2: GET /api/server/time?tz=America/New_York ---")
r = requests.get(f"{BASE}/server/time", params={"tz": "America/New_York"}, timeout=15)
ok("T2.status_200", r.status_code == 200, f"got {r.status_code}")
body2 = r.json() if r.status_code == 200 else {}
print("  body:", body2)
ok("T2.tz_newyork", body2.get("timezone") == "America/New_York", f"tz={body2.get('timezone')}")
local2 = body2.get("local") or ""
ok("T2.local_has_ny_offset", ("-04:00" in local2) or ("-05:00" in local2), f"local={local2}")

# ---------- T3 ----------
print("\n--- T3: GET /api/server/time?tz=NotARealZone (fallback) ---")
r = requests.get(f"{BASE}/server/time", params={"tz": "NotARealZone"}, timeout=15)
ok("T3.status_200", r.status_code == 200, f"got {r.status_code}")
body3 = r.json() if r.status_code == 200 else {}
print("  body:", body3)
ok("T3.tz_fallback_kolkata", body3.get("timezone") == "Asia/Kolkata", f"tz={body3.get('timezone')}")
ok("T3.local_has_ist_offset", "+05:30" in (body3.get("local") or ""), f"local={body3.get('local')}")

# ---------- T6 ----------
print("\n--- T6: Logins ---")
admin_tok = doctor_tok = demo_tok = None
try:
    admin_tok = login("admin@queuelive.com", "admin123")
    ok("T6.admin_login", True)
except Exception as e:
    ok("T6.admin_login", False, str(e))
try:
    doctor_tok = login("doctor@queuelive.com", "doctor123")
    ok("T6.doctor_login", True)
except Exception as e:
    ok("T6.doctor_login", False, str(e))
try:
    demo_tok = login("demo@queuelive.com", "demo123")
    ok("T6.demo_login", True)
except Exception as e:
    ok("T6.demo_login", False, str(e))

# ---------- T4 ----------
print("\n--- T4: Availability reconcile ---")
if not doctor_tok:
    print("[SKIP] T4 — no doctor token")
else:
    h_doc = {"Authorization": f"Bearer {doctor_tok}"}
    r = requests.get(f"{BASE}/services/svc_demo_clinic", timeout=20)
    ok("T4.get_service_orig", r.status_code == 200, f"got {r.status_code}")
    orig = r.json() if r.status_code == 200 else {}
    orig_payload = {
        "name": orig.get("name"),
        "provider_name": orig.get("provider_name"),
        "category": orig.get("category"),
        "description": orig.get("description") or "",
        "provider_email": orig.get("provider_email") or "",
        "location": orig.get("location") or "",
        "map_url": orig.get("map_url") or "",
        "gallery": orig.get("gallery") or [],
        "working_hours_start": orig.get("working_hours_start") or "09:00",
        "working_hours_end": orig.get("working_hours_end") or "18:00",
        "slot_minutes": orig.get("slot_minutes") or 15,
        "shifts": orig.get("shifts") or [],
        "date_shift_overrides": orig.get("date_shift_overrides") or {},
        "unavailable_dates": orig.get("unavailable_dates") or [],
        "unavailable_slots": orig.get("unavailable_slots") or {},
    }
    print(f"  original unavailable_dates: {orig_payload['unavailable_dates']}")
    print(f"  original date_shift_overrides keys: {list(orig_payload['date_shift_overrides'].keys())}")

    test_body = {
        "name": orig_payload["name"],
        "provider_name": orig_payload["provider_name"],
        "category": orig_payload["category"],
        "description": orig_payload["description"],
        "provider_email": orig_payload["provider_email"],
        "location": orig_payload["location"],
        "map_url": orig_payload["map_url"],
        "gallery": orig_payload["gallery"],
        "working_hours_start": "09:00",
        "working_hours_end": "18:00",
        "slot_minutes": 15,
        "shifts": [],
        "date_shift_overrides": {
            "2099-01-15": [{"label":"Morning","start":"09:00","end":"12:00","enabled":True}]
        },
        "unavailable_dates": ["2099-01-15", "2099-01-20"],
        "unavailable_slots": {},
    }
    r = requests.post(f"{BASE}/services/svc_demo_clinic/availability",
                      json=test_body, headers=h_doc, timeout=20)
    ok("T4.post_availability", r.status_code == 200, f"got {r.status_code} body={r.text[:300]}")

    r = requests.get(f"{BASE}/services/svc_demo_clinic", timeout=20)
    ok("T4.get_service_after", r.status_code == 200, f"got {r.status_code}")
    after = r.json() if r.status_code == 200 else {}
    ud = after.get("unavailable_dates") or []
    dso = after.get("date_shift_overrides") or {}
    print(f"  after unavailable_dates: {ud}")
    print(f"  after date_shift_overrides['2099-01-15']: {dso.get('2099-01-15')}")
    ok("T4.reconcile_removed_15", "2099-01-15" not in ud, f"unavailable_dates={ud}")
    ok("T4.reconcile_kept_20", "2099-01-20" in ud, f"unavailable_dates={ud}")
    shifts_15 = dso.get("2099-01-15") or []
    has_morning = any(
        (s.get("label") == "Morning" and s.get("enabled") is True
         and s.get("start") == "09:00" and s.get("end") == "12:00")
        for s in shifts_15
    )
    ok("T4.override_morning_kept", has_morning, f"shifts_15={shifts_15}")

    r = requests.post(f"{BASE}/services/svc_demo_clinic/availability",
                      json=orig_payload, headers=h_doc, timeout=20)
    ok("T4.restore_original", r.status_code == 200, f"got {r.status_code}")

# ---------- T5 ----------
print("\n--- T5: Regression /slots?date=TODAY+7 ---")
today_ist = datetime.now(timezone.utc).astimezone(ZoneInfo("Asia/Kolkata")).date()
target = (today_ist + timedelta(days=7)).strftime("%Y-%m-%d")
r = requests.get(f"{BASE}/services/svc_demo_clinic/slots", params={"date": target}, timeout=20)
ok("T5.slots_status_200", r.status_code == 200, f"got {r.status_code} body={r.text[:300]}")
slots_body = r.json() if r.status_code == 200 else {}
slots_list = slots_body.get("slots") or []
shifts = slots_body.get("shifts") or []
print(f"  date={target} available={slots_body.get('available')} slots_count={len(slots_list)} shifts={len(shifts)}")
if shifts:
    ok("T5.slots_nonempty_when_shifts", len(slots_list) > 0,
       f"shifts={len(shifts)} slots={len(slots_list)}")
else:
    ok("T5.no_shifts_acceptable", True, "no shifts configured — empty slots OK")

# ---------- SUMMARY ----------
print("\n========== SUMMARY ==========")
print(f"PASS: {len(PASS)}")
print(f"FAIL: {len(FAIL)}")
for f in FAIL:
    print(f"  - {f}")

sys.exit(0 if not FAIL else 1)
