"""
Backend regression tests for Google Social Login endpoint
POST /api/auth/google/session
Plus light regression against existing auth + admin endpoints.
"""
import os
import sys
import json
import requests
from pathlib import Path

# Read backend URL from /app/frontend/.env
FRONTEND_ENV = Path("/app/frontend/.env")
BASE_URL = None
for line in FRONTEND_ENV.read_text().splitlines():
    if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
        BASE_URL = line.split("=", 1)[1].strip().strip('"')
        break
assert BASE_URL, "Could not read EXPO_PUBLIC_BACKEND_URL from frontend/.env"
API = f"{BASE_URL}/api"
print(f"Target API: {API}")

results = []
def record(name, ok, detail=""):
    status = "PASS" if ok else "FAIL"
    print(f"  [{status}] {name} {detail}")
    results.append((name, ok, detail))


def post(path, body=None, token=None, headers=None):
    h = headers.copy() if headers else {}
    if token:
        h["Authorization"] = f"Bearer {token}"
    h.setdefault("Content-Type", "application/json")
    return requests.post(f"{API}{path}", data=json.dumps(body) if body is not None else None, headers=h, timeout=30)


def get(path, token=None):
    h = {}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return requests.get(f"{API}{path}", headers=h, timeout=30)


print("\n=== T1: Missing/empty session_id -> 400 'Missing session_id' ===")
r = post("/auth/google/session", {"session_id": ""})
ok = r.status_code == 400
record("T1 status==400", ok, f"got {r.status_code}")
try:
    detail = r.json().get("detail")
except Exception:
    detail = None
record("T1 detail=='Missing session_id'", detail == "Missing session_id", f"got {detail!r}")


print("\n=== T2: Invalid/made-up session_id -> 401 'Google session could not be verified...' ===")
r = post("/auth/google/session", {"session_id": "definitely-not-a-real-id-test123"})
ok = r.status_code == 401
record("T2 status==401", ok, f"got {r.status_code}")
try:
    detail = r.json().get("detail")
except Exception:
    detail = None
expected_msg = "Google session could not be verified. Please try again."
record(f"T2 detail=={expected_msg!r}", detail == expected_msg, f"got {detail!r}")


print("\n=== T3: Malformed body {} -> 422 validation error ===")
r = post("/auth/google/session", {})
ok = r.status_code == 422
record("T3 status==422", ok, f"got {r.status_code}")
try:
    body = r.json()
    det = body.get("detail")
    mentions = isinstance(det, list) and any(
        "session_id" in (e.get("loc") or []) or "session_id" in json.dumps(e)
        for e in det
    )
    record("T3 validation error mentions session_id", mentions, f"detail={det}")
except Exception as e:
    record("T3 body is JSON", False, str(e))


print("\n=== T4: Regression — existing auth/admin endpoints still work ===")

r = post("/auth/login", {"email": "demo@queuelive.com", "password": "demo123"})
record("T4a demo login 200", r.status_code == 200, f"got {r.status_code}")

r = post("/auth/login", {"email": "admin@queuelive.com", "password": "admin123"})
record("T4b admin login 200", r.status_code == 200, f"got {r.status_code}")
admin_token = r.json()["access_token"] if r.status_code == 200 else None

r = post("/auth/forgot-password", {"email": "demo@queuelive.com"})
ok = r.status_code == 200
record("T4c forgot-password 200", ok, f"got {r.status_code}")
if ok:
    body = r.json()
    record("T4c forgot-password ok=true", body.get("ok") is True, f"body={body}")

if admin_token:
    r = get("/admin/stats", token=admin_token)
    ok = r.status_code == 200
    record("T4d admin stats 200", ok, f"got {r.status_code}")
    if ok:
        body = r.json()
        has_keys = all(k in body for k in ("users", "services", "appointments"))
        record("T4d admin stats has users/services/appointments", has_keys, f"keys={list(body.keys())}")


print("\n================ SUMMARY ================")
passed = sum(1 for _, ok, _ in results if ok)
total = len(results)
for name, ok, detail in results:
    print(f"  [{'PASS' if ok else 'FAIL'}] {name} {detail}")
print(f"\n{passed}/{total} checks PASSED")
sys.exit(0 if passed == total else 1)
