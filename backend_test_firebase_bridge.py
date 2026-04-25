"""
Firebase Auth Bridge — backend regression test
Endpoint: POST /api/auth/firebase-bridge
Plus regression on existing /auth/login + /auth/google/session.
"""
import os
import json
import base64
import uuid
import sys
import requests

BASE = "https://wait-status-live.preview.emergentagent.com/api"

ADMIN_EMAIL = "admin@queuelive.com"
ADMIN_PASS = "admin123"
DOCTOR_EMAIL = "doctor@queuelive.com"
DOCTOR_PASS = "doctor123"
DEMO_EMAIL = "demo@queuelive.com"
DEMO_PASS = "demo123"

results = []


def record(name, ok, detail=""):
    results.append((name, ok, detail))
    flag = "PASS" if ok else "FAIL"
    print(f"[{flag}] {name} — {detail}")


def b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def make_unsigned_jwt(payload: dict) -> str:
    h = b64url(b'{"alg":"none","typ":"JWT"}')
    p = b64url(json.dumps(payload).encode())
    return f"{h}.{p}."


def login(email, password):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": password}, timeout=30)
    if r.status_code != 200:
        return None, r
    return r.json()["access_token"], r


def admin_token():
    tk, _ = login(ADMIN_EMAIL, ADMIN_PASS)
    return tk


def main():
    # --- T1 Empty id_token ---
    r = requests.post(f"{BASE}/auth/firebase-bridge", json={"id_token": ""}, timeout=30)
    ok = r.status_code == 400 and r.json().get("detail") == "Missing id_token"
    record("T1 empty id_token -> 400 Missing id_token", ok, f"status={r.status_code} body={r.text[:200]}")

    # --- T2 Garbage non-JWT ---
    r = requests.post(f"{BASE}/auth/firebase-bridge", json={"id_token": "not-a-jwt"}, timeout=30)
    ok = r.status_code == 401 and r.json().get("detail") == "Could not parse Firebase token."
    record("T2 garbage token -> 401 Could not parse Firebase token.", ok, f"status={r.status_code} body={r.text[:200]}")

    # --- T3 New email happy path ---
    rand = uuid.uuid4().hex[:8]
    new_email = f"fbtest_{rand}@swiq.dev"
    new_uid = f"fbtest_uid_{rand}"
    payload = {
        "email": new_email,
        "name": "Firebase Tester",
        "sub": new_uid,
        "firebase": {"sign_in_provider": "password"},
    }
    token = make_unsigned_jwt(payload)
    r = requests.post(
        f"{BASE}/auth/firebase-bridge",
        json={"id_token": token, "name": "Firebase Tester", "auth_provider": "password"},
        timeout=30,
    )
    ok = r.status_code == 200
    body = r.json() if ok else {}
    if ok:
        u = body.get("user", {})
        ok = (
            "access_token" in body
            and body.get("token_type") == "bearer"
            and u.get("email") == new_email
            and u.get("role") == "customer"
            and u.get("auth_provider") == "password"
        )
    record(
        "T3 new email -> 200 TokenOut + correct user shape",
        ok,
        f"status={r.status_code} keys={list(body.keys()) if isinstance(body, dict) else r.text[:300]}",
    )
    new_user_id = body.get("user", {}).get("user_id") if isinstance(body, dict) else None

    # --- T3b Confirm in admin/users ---
    atk = admin_token()
    if not atk:
        record("T3b admin login pre-check", False, "admin login failed")
    else:
        r = requests.get(f"{BASE}/admin/users?q={new_email}", headers={"Authorization": f"Bearer {atk}"}, timeout=30)
        ok = r.status_code == 200
        users = r.json() if ok else []
        match = next((u for u in users if u.get("email") == new_email), None)
        ok = ok and match is not None and match.get("auth_provider") == "password"
        record(
            "T3b GET /admin/users contains new user with auth_provider=password",
            ok,
            f"status={r.status_code} match={match}",
        )

    # --- T4 Existing user (demo@queuelive.com), no duplicate ---
    # Count before
    r = requests.get(f"{BASE}/admin/users?q={DEMO_EMAIL}", headers={"Authorization": f"Bearer {atk}"}, timeout=30)
    before = [u for u in (r.json() if r.status_code == 200 else []) if u.get("email") == DEMO_EMAIL]
    before_count = len(before)
    demo_user_id_before = before[0]["user_id"] if before else None

    payload2 = {
        "email": DEMO_EMAIL,
        "name": "Demo Returning",
        "sub": "fbtest_uid_demo_existing",
        "firebase": {"sign_in_provider": "google.com"},
    }
    token2 = make_unsigned_jwt(payload2)
    r = requests.post(
        f"{BASE}/auth/firebase-bridge",
        json={"id_token": token2, "auth_provider": "google.com"},
        timeout=30,
    )
    ok = r.status_code == 200
    b2 = r.json() if ok else {}
    ret_uid = b2.get("user", {}).get("user_id") if isinstance(b2, dict) else None
    ret_email = b2.get("user", {}).get("email") if isinstance(b2, dict) else None
    ok_same_id = (demo_user_id_before is not None) and (ret_uid == demo_user_id_before)
    record(
        "T4 existing email -> 200, same user_id (no duplicate)",
        ok and ret_email == DEMO_EMAIL and ok_same_id,
        f"status={r.status_code} before_user_id={demo_user_id_before} returned_user_id={ret_uid}",
    )

    # Count after
    r = requests.get(f"{BASE}/admin/users?q={DEMO_EMAIL}", headers={"Authorization": f"Bearer {atk}"}, timeout=30)
    after = [u for u in (r.json() if r.status_code == 200 else []) if u.get("email") == DEMO_EMAIL]
    record(
        "T4b user count for demo email unchanged",
        len(after) == before_count,
        f"before={before_count} after={len(after)}",
    )

    # --- T5 JWT missing email claim ---
    payload3 = {"name": "No Email", "sub": "noemail_uid"}
    token3 = make_unsigned_jwt(payload3)
    r = requests.post(f"{BASE}/auth/firebase-bridge", json={"id_token": token3}, timeout=30)
    ok = r.status_code == 400 and r.json().get("detail") == "Firebase token has no email claim."
    record("T5 no email claim -> 400 Firebase token has no email claim.", ok, f"status={r.status_code} body={r.text[:200]}")

    # --- T6 Regression: classic logins ---
    for email, pw in [(ADMIN_EMAIL, ADMIN_PASS), (DOCTOR_EMAIL, DOCTOR_PASS), (DEMO_EMAIL, DEMO_PASS)]:
        tk, r = login(email, pw)
        record(f"T6 login {email} -> 200", r.status_code == 200, f"status={r.status_code}")

    # T6b Google session empty -> 400 Missing session_id
    r = requests.post(f"{BASE}/auth/google/session", json={"session_id": ""}, timeout=30)
    ok = r.status_code == 400 and r.json().get("detail") == "Missing session_id"
    record("T6b /auth/google/session empty session_id -> 400 Missing session_id", ok, f"status={r.status_code} body={r.text[:200]}")

    # --- Cleanup: delete the new fbtest user via admin ---
    if new_user_id and atk:
        r = requests.delete(f"{BASE}/admin/users/{new_user_id}", headers={"Authorization": f"Bearer {atk}"}, timeout=30)
        record(
            f"Cleanup: DELETE /admin/users/{new_user_id}",
            r.status_code in (200, 204),
            f"status={r.status_code} body={r.text[:200]}",
        )

    # --- Summary ---
    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\n=== {passed}/{total} PASSED ===")
    for n, ok, d in results:
        if not ok:
            print(f"  FAIL: {n} -- {d}")
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
