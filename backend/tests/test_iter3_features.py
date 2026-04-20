"""Iteration 3 tests: profile management + 30-day calendar scheduling + phone on walk-ins."""
import os
import pytest
import requests
from datetime import datetime, timedelta

BASE = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://wait-status-live.preview.emergentagent.com').rstrip('/')
API = f"{BASE}/api"

TOMORROW = (datetime.utcnow() + timedelta(days=1)).strftime("%Y-%m-%d")
DAY_AFTER = (datetime.utcnow() + timedelta(days=2)).strftime("%Y-%m-%d")


def _login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=15)
    assert r.status_code == 200, f"login failed {email}: {r.text}"
    return r.json()


@pytest.fixture(scope="module")
def customer():
    return _login("demo@queuelive.com", "demo123")


@pytest.fixture(scope="module")
def doctor():
    return _login("doctor@queuelive.com", "doctor123")


@pytest.fixture(scope="module")
def stylist():
    return _login("stylist@queuelive.com", "stylist123")


def _h(tok):
    return {"Authorization": f"Bearer {tok['access_token']}"}


# ============ Profile / auth/me ============
class TestProfile:
    def test_put_me_updates_fields(self, customer):
        payload = {
            "name": "Demo Customer",
            "phone": "+1 555 0100",
            "address": "123 TEST Street",
            "photo": "data:image/png;base64,iVBORw0KGgo=",
        }
        r = requests.put(f"{API}/auth/me", json=payload, headers=_h(customer), timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["phone"] == payload["phone"]
        assert body["address"] == payload["address"]
        assert body["photo"].startswith("data:image/png")

        # GET to verify persistence
        r2 = requests.get(f"{API}/auth/me", headers=_h(customer), timeout=15)
        assert r2.status_code == 200
        assert r2.json()["phone"] == payload["phone"]

    def test_register_accepts_phone(self):
        email = f"TEST_iter3_{datetime.utcnow().timestamp():.0f}@example.com"
        r = requests.post(f"{API}/auth/register", json={
            "email": email, "password": "pw12345", "name": "TEST Phone User", "phone": "+1 555 9999"
        }, timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["user"]["phone"] == "+1 555 9999"


# ============ Slots endpoint ============
class TestSlots:
    SVC = "svc_demo_clinic"

    def test_slots_returns_list(self):
        r = requests.get(f"{API}/services/{self.SVC}/slots", params={"date": TOMORROW}, timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["available"] is True
        assert body["date"] == TOMORROW
        assert isinstance(body["slots"], list) and len(body["slots"]) > 0
        s0 = body["slots"][0]
        for k in ("time", "booked", "capacity", "available"):
            assert k in s0, f"missing {k} in slot"
        # default 09:00 start + 15 min step => first slot 09:00
        assert s0["time"] == "09:00"

    def test_slots_unavailable_date(self, doctor):
        # mark DAY_AFTER unavailable
        r = requests.post(
            f"{API}/services/{self.SVC}/availability",
            json={"unavailable_dates": [DAY_AFTER]},
            headers=_h(doctor), timeout=15,
        )
        assert r.status_code == 200, r.text
        assert DAY_AFTER in r.json()["unavailable_dates"]

        r2 = requests.get(f"{API}/services/{self.SVC}/slots", params={"date": DAY_AFTER}, timeout=15)
        assert r2.status_code == 200
        body = r2.json()
        assert body["available"] is False
        assert body["slots"] == []

        # cleanup - clear unavailable
        requests.post(
            f"{API}/services/{self.SVC}/availability",
            json={"unavailable_dates": []},
            headers=_h(doctor), timeout=15,
        )

    def test_availability_forbidden_for_customer(self, customer):
        r = requests.post(
            f"{API}/services/{self.SVC}/availability",
            json={"unavailable_dates": ["2030-01-01"]},
            headers=_h(customer), timeout=15,
        )
        assert r.status_code == 403


# ============ Appointment booking ============
class TestBooking:
    SVC = "svc_demo_salon"  # use stylist's service to avoid clash with clinic tests

    def _cleanup(self, customer):
        # cancel any active appt for customer on this service
        r = requests.get(f"{API}/appointments/active", headers=_h(customer), timeout=15)
        if r.status_code == 200 and r.json().get("active"):
            aid = r.json()["active"]["appointment_id"]
            requests.delete(f"{API}/appointments/{aid}", headers=_h(customer), timeout=15)

    def test_scheduled_booking_with_date_time(self, customer):
        self._cleanup(customer)
        # Use a far-future unique time to avoid collisions
        r = requests.post(f"{API}/appointments", json={
            "service_id": self.SVC,
            "scheduled_date": TOMORROW,
            "scheduled_time": "10:30",
            "phone": "+1 555 0100",
        }, headers=_h(customer), timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "scheduled"
        assert body["scheduled_date"] == TOMORROW
        assert body["scheduled_time"] == "10:30"
        assert body["user_phone"] == "+1 555 0100"
        # cleanup
        requests.delete(f"{API}/appointments/{body['appointment_id']}", headers=_h(customer), timeout=15)

    def test_live_queue_without_date(self, customer):
        self._cleanup(customer)
        r = requests.post(f"{API}/appointments", json={
            "service_id": self.SVC,
            "phone": "+1 555 0100",
        }, headers=_h(customer), timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "waiting"
        assert body["scheduled_date"] is None
        assert body["user_phone"] == "+1 555 0100"
        requests.delete(f"{API}/appointments/{body['appointment_id']}", headers=_h(customer), timeout=15)


# ============ Walk-in with phone ============
class TestWalkIn:
    SVC = "svc_demo_clinic"

    def test_walkin_stores_phone_and_appears_in_queue(self, doctor):
        phone = "+1 555 8888"
        name = f"TEST_walkin_{int(datetime.utcnow().timestamp())}"
        r = requests.post(f"{API}/services/{self.SVC}/walk-in", json={
            "name": name, "phone": phone
        }, headers=_h(doctor), timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["user_phone"] == phone
        assert name in body["user_name"]
        aid = body["appointment_id"]

        # queue should show the phone
        q = requests.get(f"{API}/services/{self.SVC}/queue", timeout=15)
        assert q.status_code == 200
        qb = q.json()
        match = [a for a in qb["queue"] if a["appointment_id"] == aid]
        assert match, "walk-in not in queue"
        assert match[0]["user_phone"] == phone

        # cleanup
        requests.post(f"{API}/services/{self.SVC}/skip/{aid}", headers=_h(doctor), timeout=15)


# ============ Regression: login still works ============
class TestRegression:
    def test_all_demo_logins(self):
        for e, p in [
            ("demo@queuelive.com", "demo123"),
            ("doctor@queuelive.com", "doctor123"),
            ("stylist@queuelive.com", "stylist123"),
            ("admin@queuelive.com", "admin123"),
        ]:
            r = requests.post(f"{API}/auth/login", json={"email": e, "password": p}, timeout=15)
            assert r.status_code == 200, f"{e} login failed"

    def test_services_have_client_code(self):
        r = requests.get(f"{API}/services", timeout=15)
        assert r.status_code == 200
        svcs = r.json()
        assert len(svcs) >= 5
        for s in svcs:
            assert s.get("client_code"), f"{s['service_id']} missing client_code"
            # iter-3 fields
            assert "working_hours_start" in s
            assert "working_hours_end" in s
            assert "slot_minutes" in s
            assert isinstance(s.get("unavailable_dates", []), list)
