"""QueueLive backend tests - auth, services, appointments, staff controls, websocket."""
import os
import uuid
import asyncio
import json
import pytest
import requests
import websockets

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://wait-status-live.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"
WS_URL = API.replace("https://", "wss://").replace("http://", "ws://")

DEMO_CUST = {"email": "demo@queuelive.com", "password": "demo123"}
DOCTOR = {"email": "doctor@queuelive.com", "password": "doctor123"}
STYLIST = {"email": "stylist@queuelive.com", "password": "stylist123"}
ADMIN = {"email": "admin@queuelive.com", "password": "admin123"}


def _login(creds):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=15)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()


def _h(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


# ========== AUTH ==========
class TestAuth:
    def test_login_demo_customer(self):
        data = _login(DEMO_CUST)
        assert data["user"]["role"] == "customer"
        assert data["access_token"]

    def test_login_invalid(self):
        r = requests.post(f"{API}/auth/login", json={"email": "demo@queuelive.com", "password": "wrong"})
        assert r.status_code == 401

    def test_me_jwt(self):
        tok = _login(DEMO_CUST)["access_token"]
        r = requests.get(f"{API}/auth/me", headers=_h(tok))
        assert r.status_code == 200
        assert r.json()["email"] == "demo@queuelive.com"

    def test_me_no_token(self):
        r = requests.get(f"{API}/auth/me")
        assert r.status_code == 401

    def test_register_new_customer(self):
        email = f"TEST_{uuid.uuid4().hex[:8]}@test.com"
        r = requests.post(f"{API}/auth/register", json={
            "email": email, "password": "pass1234", "name": "Test U", "role": "customer"
        })
        assert r.status_code == 200
        assert r.json()["user"]["email"] == email.lower()

    def test_register_duplicate(self):
        r = requests.post(f"{API}/auth/register", json={
            "email": "demo@queuelive.com", "password": "x", "name": "Dup", "role": "customer"
        })
        assert r.status_code == 400


# ========== SERVICES ==========
class TestServices:
    def test_list_services(self):
        r = requests.get(f"{API}/services")
        assert r.status_code == 200
        svcs = r.json()
        ids = {s["service_id"] for s in svcs}
        assert "svc_demo_clinic" in ids
        assert "svc_demo_salon" in ids
        assert len(svcs) >= 5

    def test_filter_by_category(self):
        r = requests.get(f"{API}/services", params={"category": "clinic"})
        assert r.status_code == 200
        assert all(s["category"] == "clinic" for s in r.json())

    def test_get_service_by_id(self):
        r = requests.get(f"{API}/services/svc_demo_clinic")
        assert r.status_code == 200
        assert r.json()["name"] == "City Health Clinic"

    def test_get_service_404(self):
        r = requests.get(f"{API}/services/nonexistent")
        assert r.status_code == 404

    def test_queue_snapshot(self):
        r = requests.get(f"{API}/services/svc_demo_clinic/queue")
        assert r.status_code == 200
        d = r.json()
        assert "queue" in d
        assert "waiting_count" in d
        assert "avg_minutes_per_person" in d
        assert "status" in d


# ========== APPOINTMENTS ==========
class TestAppointments:
    @classmethod
    def setup_class(cls):
        cls.cust = _login(DEMO_CUST)
        cls.tok = cls.cust["access_token"]
        # Cancel any existing active appointments
        r = requests.get(f"{API}/appointments/mine", headers=_h(cls.tok))
        for a in r.json():
            if a["status"] in ("waiting", "serving"):
                requests.delete(f"{API}/appointments/{a['appointment_id']}", headers=_h(cls.tok))

    def test_01_book(self):
        r = requests.post(f"{API}/appointments",
                          json={"service_id": "svc_demo_dental"}, headers=_h(self.tok))
        assert r.status_code == 200, r.text
        TestAppointments.appt_id = r.json()["appointment_id"]

    def test_02_duplicate_prevented(self):
        r = requests.post(f"{API}/appointments",
                          json={"service_id": "svc_demo_dental"}, headers=_h(self.tok))
        assert r.status_code == 400

    def test_03_mine_lists(self):
        r = requests.get(f"{API}/appointments/mine", headers=_h(self.tok))
        assert r.status_code == 200
        assert any(a["appointment_id"] == self.appt_id for a in r.json())

    def test_04_active_with_eta(self):
        r = requests.get(f"{API}/appointments/active", headers=_h(self.tok))
        assert r.status_code == 200
        active = r.json()["active"]
        assert active is not None
        assert "eta_minutes" in active
        assert "position" in active
        assert active["service_name"] == "Bright Smile Dental"

    def test_05_cancel(self):
        r = requests.delete(f"{API}/appointments/{self.appt_id}", headers=_h(self.tok))
        assert r.status_code == 200
        # verify no longer active
        r2 = requests.get(f"{API}/appointments/active", headers=_h(self.tok))
        assert r2.json()["active"] is None

    def test_06_book_closed_service(self):
        admin_tok = _login(ADMIN)["access_token"]
        # Close it
        requests.post(f"{API}/services/svc_demo_rto/status",
                      json={"status": "closed"}, headers=_h(admin_tok))
        r = requests.post(f"{API}/appointments",
                          json={"service_id": "svc_demo_rto"}, headers=_h(self.tok))
        # Reopen
        requests.post(f"{API}/services/svc_demo_rto/status",
                      json={"status": "running"}, headers=_h(admin_tok))
        assert r.status_code == 400


# ========== STAFF CONTROLS ==========
class TestStaff:
    @classmethod
    def setup_class(cls):
        cls.cust_tok = _login(DEMO_CUST)["access_token"]
        cls.doc_tok = _login(DOCTOR)["access_token"]
        cls.admin_tok = _login(ADMIN)["access_token"]
        # cleanup customer active
        r = requests.get(f"{API}/appointments/mine", headers=_h(cls.cust_tok))
        for a in r.json():
            if a["status"] in ("waiting", "serving"):
                requests.delete(f"{API}/appointments/{a['appointment_id']}", headers=_h(cls.cust_tok))

    def test_status_forbidden_for_customer(self):
        r = requests.post(f"{API}/services/svc_demo_clinic/status",
                          json={"status": "paused"}, headers=_h(self.cust_tok))
        assert r.status_code == 403

    def test_call_next_forbidden_for_customer(self):
        r = requests.post(f"{API}/services/svc_demo_clinic/call-next", headers=_h(self.cust_tok))
        assert r.status_code == 403

    def test_staff_status_update(self):
        r = requests.post(f"{API}/services/svc_demo_clinic/status",
                          json={"status": "paused"}, headers=_h(self.doc_tok))
        assert r.status_code == 200
        assert r.json()["status"] == "paused"
        # reset
        r2 = requests.post(f"{API}/services/svc_demo_clinic/status",
                           json={"status": "running"}, headers=_h(self.doc_tok))
        assert r2.status_code == 200

    def test_call_next_flow(self):
        # book as customer
        b = requests.post(f"{API}/appointments",
                          json={"service_id": "svc_demo_clinic"}, headers=_h(self.cust_tok))
        assert b.status_code == 200
        appt_id = b.json()["appointment_id"]
        # call-next as doctor
        r = requests.post(f"{API}/services/svc_demo_clinic/call-next", headers=_h(self.doc_tok))
        assert r.status_code == 200
        # verify active position = 0 (serving)
        act = requests.get(f"{API}/appointments/active", headers=_h(self.cust_tok)).json()
        assert act["active"] is not None
        assert act["active"]["position"] == 0
        # complete
        c = requests.post(f"{API}/services/svc_demo_clinic/complete/{appt_id}",
                          headers=_h(self.doc_tok))
        assert c.status_code == 200
        act2 = requests.get(f"{API}/appointments/active", headers=_h(self.cust_tok)).json()
        assert act2["active"] is None

    def test_skip(self):
        b = requests.post(f"{API}/appointments",
                          json={"service_id": "svc_demo_barber"}, headers=_h(self.cust_tok))
        assert b.status_code == 200
        appt_id = b.json()["appointment_id"]
        r = requests.post(f"{API}/services/svc_demo_barber/skip/{appt_id}",
                          headers=_h(self.admin_tok))
        assert r.status_code == 200


# ========== WEBSOCKET ==========
class TestWebSocket:
    @pytest.mark.asyncio
    async def test_ws_initial_snapshot_and_broadcast(self):
        cust_tok = _login(DEMO_CUST)["access_token"]
        # cleanup
        r = requests.get(f"{API}/appointments/mine", headers=_h(cust_tok))
        for a in r.json():
            if a["status"] in ("waiting", "serving"):
                requests.delete(f"{API}/appointments/{a['appointment_id']}", headers=_h(cust_tok))

        svc = "svc_demo_salon"
        uri = f"{WS_URL}/ws/queue/{svc}"
        async with websockets.connect(uri, open_timeout=15) as ws:
            first = await asyncio.wait_for(ws.recv(), timeout=10)
            data = json.loads(first)
            assert data["type"] == "queue_update"
            assert data["data"]["service_id"] == svc

            # trigger broadcast by booking
            requests.post(f"{API}/appointments",
                          json={"service_id": svc}, headers=_h(cust_tok))
            msg = await asyncio.wait_for(ws.recv(), timeout=10)
            d2 = json.loads(msg)
            assert d2["type"] == "queue_update"
            assert d2["data"]["waiting_count"] >= 1
