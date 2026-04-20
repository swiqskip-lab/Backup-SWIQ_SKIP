"""
Iteration 4 backend tests:
- GET /api/appointments/by-date (staff only, 403 for customer)
- GET /api/users/{user_id} (staff only, walk-in returns minimal info)
- POST /api/appointments/{id}/cancel with reason -> persists cancellation_reason & cancelled_by
- POST /api/appointments/{id}/reschedule -> updates date/time, status='scheduled', rescheduled_from set
- GET /api/services/{id}/slots reflects unavailable_slots[date] as blocked=true / available=false
- POST /api/services/{id}/availability accepts unavailable_slots map
- Regression smoke: login all 4 users, client_code, walk-in with phone, status toggle
"""
import os
import pytest
import requests
from datetime import datetime, timedelta

BASE = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://wait-status-live.preview.emergentagent.com").rstrip("/")
API = f"{BASE}/api"

CLINIC = "svc_demo_clinic"
RTO = "svc_demo_rto"


def _login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, f"login failed {email}: {r.status_code} {r.text}"
    return r.json()["access_token"], r.json()["user"]


@pytest.fixture(scope="module")
def customer():
    tok, u = _login("demo@queuelive.com", "demo123")
    return {"token": tok, "user": u, "h": {"Authorization": f"Bearer {tok}"}}


@pytest.fixture(scope="module")
def doctor():
    tok, u = _login("doctor@queuelive.com", "doctor123")
    return {"token": tok, "user": u, "h": {"Authorization": f"Bearer {tok}"}}


@pytest.fixture(scope="module")
def admin():
    tok, u = _login("admin@queuelive.com", "admin123")
    return {"token": tok, "user": u, "h": {"Authorization": f"Bearer {tok}"}}


def _future_date(days=2):
    return (datetime.utcnow().date() + timedelta(days=days)).isoformat()


# ---------- Regression smoke ----------
def test_all_demo_logins():
    for email, pwd in [
        ("demo@queuelive.com", "demo123"),
        ("doctor@queuelive.com", "doctor123"),
        ("stylist@queuelive.com", "stylist123"),
        ("admin@queuelive.com", "admin123"),
    ]:
        r = requests.post(f"{API}/auth/login", json={"email": email, "password": pwd}, timeout=30)
        assert r.status_code == 200, f"{email} -> {r.status_code} {r.text}"


def test_services_have_client_code():
    r = requests.get(f"{API}/services", timeout=30)
    assert r.status_code == 200
    svcs = r.json()
    assert len(svcs) >= 5
    assert all(s.get("client_code") for s in svcs)


# ---------- by-date (staff only) ----------
def test_by_date_forbidden_for_customer(customer):
    r = requests.get(
        f"{API}/appointments/by-date",
        params={"service_id": CLINIC, "date": _future_date(2)},
        headers=customer["h"], timeout=30,
    )
    assert r.status_code == 403


def test_by_date_ok_for_staff(doctor):
    r = requests.get(
        f"{API}/appointments/by-date",
        params={"service_id": CLINIC, "date": _future_date(2)},
        headers=doctor["h"], timeout=30,
    )
    assert r.status_code == 200
    body = r.json()
    assert "date" in body and "appointments" in body
    assert isinstance(body["appointments"], list)


# ---------- users/{id} (staff only) ----------
def test_get_user_forbidden_for_customer(customer):
    r = requests.get(f"{API}/users/{customer['user']['user_id']}", headers=customer["h"], timeout=30)
    assert r.status_code == 403


def test_get_user_ok_for_staff(doctor, customer):
    r = requests.get(f"{API}/users/{customer['user']['user_id']}", headers=doctor["h"], timeout=30)
    assert r.status_code == 200
    body = r.json()
    assert body["user_id"] == customer["user"]["user_id"]
    assert body["email"] == "demo@queuelive.com"


def test_get_user_walkin_minimal(doctor):
    r = requests.get(f"{API}/users/walkin_abc12345", headers=doctor["h"], timeout=30)
    assert r.status_code == 200
    body = r.json()
    assert body["user_id"].startswith("walkin_")
    assert body["name"] == "Walk-in"
    assert body["role"] == "customer"


# ---------- cancel with reason ----------
def test_cancel_with_reason_persists(customer):
    # Book a scheduled appointment on RTO (future date) to avoid live-queue duplicate guard
    date = _future_date(3)
    # Get a slot
    slots = requests.get(f"{API}/services/{RTO}/slots", params={"date": date}, timeout=30).json()
    slot_time = next((s["time"] for s in slots["slots"] if s["available"]), None)
    assert slot_time
    r = requests.post(f"{API}/appointments",
        json={"service_id": RTO, "scheduled_date": date, "scheduled_time": slot_time},
        headers=customer["h"], timeout=30)
    assert r.status_code == 200, r.text
    appt_id = r.json()["appointment_id"]
    assert r.json()["status"] == "scheduled"
    # Cancel with reason
    reason = "TEST iter4 reason - change of plan"
    c = requests.post(f"{API}/appointments/{appt_id}/cancel",
        json={"reason": reason}, headers=customer["h"], timeout=30)
    assert c.status_code == 200
    # Verify via /appointments/mine
    mine = requests.get(f"{API}/appointments/mine", headers=customer["h"], timeout=30).json()
    match = next((a for a in mine if a["appointment_id"] == appt_id), None)
    assert match is not None
    assert match["status"] == "cancelled"
    assert match["cancellation_reason"] == reason
    assert match["cancelled_by"] == "customer"


def test_staff_cancel_sets_cancelled_by_staff(doctor, customer):
    # customer books scheduled appt on clinic
    date = _future_date(4)
    slots = requests.get(f"{API}/services/{CLINIC}/slots", params={"date": date}, timeout=30).json()
    slot_time = next((s["time"] for s in slots["slots"] if s["available"]), None)
    r = requests.post(f"{API}/appointments",
        json={"service_id": CLINIC, "scheduled_date": date, "scheduled_time": slot_time},
        headers=customer["h"], timeout=30)
    assert r.status_code == 200, r.text
    appt_id = r.json()["appointment_id"]
    # staff cancels
    c = requests.post(f"{API}/appointments/{appt_id}/cancel",
        json={"reason": "TEST staff-cancel"}, headers=doctor["h"], timeout=30)
    assert c.status_code == 200
    mine = requests.get(f"{API}/appointments/mine", headers=customer["h"], timeout=30).json()
    match = next((a for a in mine if a["appointment_id"] == appt_id), None)
    assert match["status"] == "cancelled"
    assert match["cancelled_by"] == "staff"


# ---------- reschedule ----------
def test_reschedule_updates_and_sets_rescheduled_from(customer):
    date1 = _future_date(5)
    slots = requests.get(f"{API}/services/{RTO}/slots", params={"date": date1}, timeout=30).json()
    t1 = next((s["time"] for s in slots["slots"] if s["available"]), None)
    r = requests.post(f"{API}/appointments",
        json={"service_id": RTO, "scheduled_date": date1, "scheduled_time": t1},
        headers=customer["h"], timeout=30)
    assert r.status_code == 200, r.text
    appt_id = r.json()["appointment_id"]
    # Reschedule to another day
    date2 = _future_date(6)
    slots2 = requests.get(f"{API}/services/{RTO}/slots", params={"date": date2}, timeout=30).json()
    t2 = next((s["time"] for s in slots2["slots"] if s["available"]), None)
    rs = requests.post(f"{API}/appointments/{appt_id}/reschedule",
        json={"scheduled_date": date2, "scheduled_time": t2},
        headers=customer["h"], timeout=30)
    assert rs.status_code == 200, rs.text
    body = rs.json()
    assert body["scheduled_date"] == date2
    assert body["scheduled_time"] == t2
    assert body["status"] == "scheduled"
    assert body["rescheduled_from"]
    assert date1 in body["rescheduled_from"]
    # cleanup
    requests.post(f"{API}/appointments/{appt_id}/cancel",
        json={"reason": "TEST cleanup"}, headers=customer["h"], timeout=30)


# ---------- slot-level availability ----------
def test_availability_accepts_unavailable_slots_and_slots_reflects(doctor):
    date = _future_date(7)
    blocked_times = ["10:00", "10:15"]
    up = requests.post(f"{API}/services/{CLINIC}/availability",
        json={"unavailable_slots": {date: blocked_times}},
        headers=doctor["h"], timeout=30)
    assert up.status_code == 200, up.text
    got = up.json()
    assert got["unavailable_slots"].get(date) == blocked_times
    # GET slots
    s = requests.get(f"{API}/services/{CLINIC}/slots", params={"date": date}, timeout=30)
    assert s.status_code == 200
    slots = {sl["time"]: sl for sl in s.json()["slots"]}
    for t in blocked_times:
        assert slots[t]["blocked"] is True
        assert slots[t]["available"] is False
    # non-blocked slot should still be available
    other = next((sl for sl in s.json()["slots"] if sl["time"] not in blocked_times), None)
    assert other and other["blocked"] is False
    # cleanup - clear
    requests.post(f"{API}/services/{CLINIC}/availability",
        json={"unavailable_slots": {}}, headers=doctor["h"], timeout=30)


def test_availability_customer_forbidden(customer):
    r = requests.post(f"{API}/services/{CLINIC}/availability",
        json={"unavailable_slots": {"2026-12-31": ["09:00"]}},
        headers=customer["h"], timeout=30)
    assert r.status_code == 403


# ---------- walk-in with phone regression ----------
def test_walkin_with_phone(doctor):
    r = requests.post(f"{API}/services/{CLINIC}/walk-in",
        json={"name": "TEST_iter4_wi", "phone": "+1 555 9999"},
        headers=doctor["h"], timeout=30)
    assert r.status_code == 200
    body = r.json()
    assert body["user_phone"] == "+1 555 9999"
    assert body["status"] == "waiting"
    # cleanup
    requests.delete(f"{API}/appointments/{body['appointment_id']}", headers=doctor["h"], timeout=30)


# ---------- status toggle regression ----------
def test_status_toggle(doctor):
    for s in ["paused", "running"]:
        r = requests.post(f"{API}/services/{CLINIC}/status",
            json={"status": s}, headers=doctor["h"], timeout=30)
        assert r.status_code == 200
        assert r.json()["status"] == s
