"""Iter 5 tests: stats endpoint, provider_email / gallery / map_url fields, availability updates."""
import os
import requests
import pytest
from datetime import datetime, timezone

BASE_URL = os.environ['EXPO_PUBLIC_BACKEND_URL'].rstrip('/')


def _login(email, password):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": password}, timeout=15)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def customer_token():
    return _login("demo@queuelive.com", "demo123")


@pytest.fixture(scope="module")
def doctor_token():
    return _login("doctor@queuelive.com", "doctor123")


# ---- services list ships new fields ----
def test_services_have_new_fields():
    r = requests.get(f"{BASE_URL}/api/services", timeout=15)
    assert r.status_code == 200
    by_id = {s["service_id"]: s for s in r.json()}
    clinic = by_id["svc_demo_clinic"]
    assert clinic["provider_email"] == "sarah.chen@cityhealth.demo"
    assert isinstance(clinic["gallery"], list) and len(clinic["gallery"]) >= 2
    assert "maps.google.com" in clinic["map_url"]
    salon = by_id["svc_demo_salon"]
    assert len(salon["gallery"]) >= 2


# ---- stats endpoint ----
def test_stats_returns_all_counts(doctor_token):
    today = datetime.now(timezone.utc).date().isoformat()
    r = requests.get(
        f"{BASE_URL}/api/services/svc_demo_clinic/stats?date={today}",
        headers={"Authorization": f"Bearer {doctor_token}"},
        timeout=15,
    )
    assert r.status_code == 200, r.text
    data = r.json()
    for k in ["attended", "cancelled_by_customer", "cancelled_by_staff", "skipped",
              "waiting", "scheduled", "serving", "total", "no_show", "date", "service_id"]:
        assert k in data, f"missing key {k}"
    assert isinstance(data["total"], int)
    assert data["date"] == today


def test_stats_forbidden_for_customer(customer_token):
    today = datetime.now(timezone.utc).date().isoformat()
    r = requests.get(
        f"{BASE_URL}/api/services/svc_demo_clinic/stats?date={today}",
        headers={"Authorization": f"Bearer {customer_token}"},
        timeout=15,
    )
    assert r.status_code == 403


def test_stats_requires_auth():
    today = datetime.now(timezone.utc).date().isoformat()
    r = requests.get(f"{BASE_URL}/api/services/svc_demo_clinic/stats?date={today}", timeout=15)
    assert r.status_code == 401


# ---- availability update accepts new fields ----
def test_availability_updates_new_fields(doctor_token):
    r = requests.post(
        f"{BASE_URL}/api/services/svc_demo_clinic/availability",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={
            "provider_email": "TEST_updated@cityhealth.demo",
            "map_url": "https://maps.google.com/?q=TEST+addr",
            "gallery": ["https://example.com/a.jpg", "https://example.com/b.jpg"],
            "description": "TEST updated description",
        },
        timeout=15,
    )
    assert r.status_code == 200, r.text
    svc = r.json()
    assert svc["provider_email"] == "TEST_updated@cityhealth.demo"
    assert svc["map_url"].endswith("TEST+addr")
    assert svc["gallery"] == ["https://example.com/a.jpg", "https://example.com/b.jpg"]
    assert svc["description"] == "TEST updated description"

    # restore original
    requests.post(
        f"{BASE_URL}/api/services/svc_demo_clinic/availability",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={
            "provider_email": "sarah.chen@cityhealth.demo",
            "map_url": "https://maps.google.com/?q=12+Market+Street+Downtown",
            "gallery": [
                "https://images.pexels.com/photos/40568/medical-appointment-doctor-healthcare-40568.jpeg?auto=compress&cs=tinysrgb&w=940",
                "https://images.pexels.com/photos/4173251/pexels-photo-4173251.jpeg?auto=compress&cs=tinysrgb&w=940",
            ],
            "description": "General physician consultation. Walk-ins welcome.",
        },
        timeout=15,
    )


def test_availability_forbidden_for_customer(customer_token):
    r = requests.post(
        f"{BASE_URL}/api/services/svc_demo_clinic/availability",
        headers={"Authorization": f"Bearer {customer_token}"},
        json={"description": "hack"},
        timeout=15,
    )
    assert r.status_code == 403
