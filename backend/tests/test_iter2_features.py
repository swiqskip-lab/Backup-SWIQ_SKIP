"""Iteration 2 features: client_code + walk-in endpoint + WebSocket broadcast."""
import os
import json
import asyncio
import pytest
import requests
import websockets

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://wait-status-live.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"
WS_URL = API.replace("https://", "wss://").replace("http://", "ws://")

DEMO_CUST = {"email": "demo@queuelive.com", "password": "demo123"}
DOCTOR = {"email": "doctor@queuelive.com", "password": "doctor123"}


def _login(creds):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=15)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _h(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


def _get_clinic_code():
    r = requests.get(f"{API}/services")
    assert r.status_code == 200
    for s in r.json():
        if s["service_id"] == "svc_demo_clinic":
            return s["client_code"]
    pytest.skip("clinic seed missing")


# ---------- client_code ----------
class TestClientCode:
    def test_list_services_include_client_code(self):
        r = requests.get(f"{API}/services")
        assert r.status_code == 200
        svcs = r.json()
        assert all("client_code" in s and s["client_code"] for s in svcs), "every service must have a non-empty client_code"
        # prefixes correct per category
        for s in svcs:
            expected = {"clinic": "CLN", "salon": "SLN", "generic": "SRV"}[s["category"]]
            assert s["client_code"].startswith(expected), f"{s['name']} code {s['client_code']} wrong prefix"
            assert s["client_code"].isupper()

    def test_by_code_valid(self):
        code = _get_clinic_code()
        r = requests.get(f"{API}/services/by-code/{code}")
        assert r.status_code == 200
        data = r.json()
        assert data["service_id"] == "svc_demo_clinic"
        assert data["name"] == "City Health Clinic"
        assert data["client_code"] == code

    def test_by_code_case_insensitive(self):
        code = _get_clinic_code()
        r = requests.get(f"{API}/services/by-code/{code.lower()}")
        assert r.status_code == 200
        assert r.json()["client_code"] == code

    def test_by_code_invalid_404(self):
        r = requests.get(f"{API}/services/by-code/ZZZFAKE")
        assert r.status_code == 404


# ---------- walk-in ----------
class TestWalkIn:
    @classmethod
    def setup_class(cls):
        cls.doc_tok = _login(DOCTOR)
        cls.cust_tok = _login(DEMO_CUST)
        cls.svc = "svc_demo_clinic"

    def test_walkin_forbidden_for_customer(self):
        r = requests.post(
            f"{API}/services/{self.svc}/walk-in",
            json={"name": "TEST_Hacker"},
            headers=_h(self.cust_tok),
        )
        assert r.status_code == 403

    def test_walkin_missing_auth(self):
        r = requests.post(f"{API}/services/{self.svc}/walk-in", json={"name": "X"})
        assert r.status_code == 401

    def test_walkin_creates_appointment(self):
        # baseline queue
        before = requests.get(f"{API}/services/{self.svc}/queue").json()
        before_count = before["waiting_count"]

        r = requests.post(
            f"{API}/services/{self.svc}/walk-in",
            json={"name": "TEST_Alice"},
            headers=_h(self.doc_tok),
        )
        assert r.status_code == 200, r.text
        appt = r.json()
        assert appt["status"] == "waiting"
        assert appt["user_name"].endswith("(walk-in)")
        assert appt["user_name"] == "TEST_Alice (walk-in)"
        assert appt["user_id"].startswith("walkin_")
        assert appt["queue_number"] >= 1

        # verify persisted via queue GET
        after = requests.get(f"{API}/services/{self.svc}/queue").json()
        assert after["waiting_count"] == before_count + 1
        ids = [a["appointment_id"] for a in after["queue"]]
        assert appt["appointment_id"] in ids

        # cleanup
        requests.post(
            f"{API}/services/{self.svc}/skip/{appt['appointment_id']}",
            headers=_h(self.doc_tok),
        )

    def test_walkin_increments_queue_number(self):
        r1 = requests.post(f"{API}/services/{self.svc}/walk-in",
                           json={"name": "TEST_B1"}, headers=_h(self.doc_tok))
        r2 = requests.post(f"{API}/services/{self.svc}/walk-in",
                           json={"name": "TEST_B2"}, headers=_h(self.doc_tok))
        assert r1.status_code == 200 and r2.status_code == 200
        assert r2.json()["queue_number"] == r1.json()["queue_number"] + 1
        # cleanup
        for a in (r1.json(), r2.json()):
            requests.post(f"{API}/services/{self.svc}/skip/{a['appointment_id']}",
                          headers=_h(self.doc_tok))


# ---------- WebSocket after walk-in ----------
class TestWalkInWS:
    @pytest.mark.asyncio
    async def test_walkin_triggers_ws_broadcast(self):
        doc_tok = _login(DOCTOR)
        svc = "svc_demo_dental"
        uri = f"{WS_URL}/ws/queue/{svc}"
        async with websockets.connect(uri, open_timeout=15) as ws:
            first = await asyncio.wait_for(ws.recv(), timeout=10)
            initial = json.loads(first)["data"]
            initial_count = initial["waiting_count"]

            # trigger walk-in
            r = requests.post(
                f"{API}/services/{svc}/walk-in",
                json={"name": "TEST_WSWalkin"},
                headers=_h(doc_tok),
            )
            assert r.status_code == 200
            appt_id = r.json()["appointment_id"]

            msg = await asyncio.wait_for(ws.recv(), timeout=10)
            data = json.loads(msg)
            assert data["type"] == "queue_update"
            assert data["data"]["waiting_count"] == initial_count + 1
            assert any(a["appointment_id"] == appt_id for a in data["data"]["queue"])

            # cleanup
            requests.post(f"{API}/services/{svc}/skip/{appt_id}", headers=_h(doc_tok))
