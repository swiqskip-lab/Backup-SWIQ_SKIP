"""
Backend regression test for new password reset endpoints.
- POST /api/auth/forgot-password
- POST /api/auth/reset-password

Uses the PUBLIC preview URL (frontend .env EXPO_PUBLIC_BACKEND_URL) + /api prefix.
Reads codes directly from MongoDB (backend .env MONGO_URL + DB_NAME).
"""
import os
import re
import sys
import json
import time
import asyncio
from pathlib import Path

import requests
from motor.motor_asyncio import AsyncIOMotorClient


def _load_env_file(path: Path) -> dict:
    env = {}
    if not path.exists():
        return env
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
    return env


FRONT_ENV = _load_env_file(Path("/app/frontend/.env"))
BACK_ENV = _load_env_file(Path("/app/backend/.env"))

BASE = FRONT_ENV.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
API = f"{BASE}/api"
MONGO_URL = BACK_ENV.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = BACK_ENV.get("DB_NAME", "test_database")

DEMO_EMAIL = "demo@queuelive.com"
DEMO_PASSWORD_ORIG = "demo123"
ADMIN_EMAIL = "admin@queuelive.com"
ADMIN_PASSWORD = "admin123"

results = []  # list of (name, ok, detail)


def log(name: str, ok: bool, detail: str = ""):
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name}: {detail}")
    results.append((name, ok, detail))


def _post(path: str, json_body=None, token: str = None, timeout=30):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return requests.post(f"{API}{path}", json=json_body or {}, headers=headers, timeout=timeout)


def _get(path: str, token: str = None, timeout=30):
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return requests.get(f"{API}{path}", headers=headers, timeout=timeout)


async def mongo_latest_reset(email: str):
    client = AsyncIOMotorClient(MONGO_URL)
    try:
        db = client[DB_NAME]
        docs = await db.password_resets.find({"email": email.lower()}, {"_id": 0}).sort("created_at", -1).to_list(20)
        return docs
    finally:
        client.close()


async def mongo_count_resets(email: str):
    client = AsyncIOMotorClient(MONGO_URL)
    try:
        db = client[DB_NAME]
        return await db.password_resets.count_documents({"email": email.lower()})
    finally:
        client.close()


def t1_forgot_valid():
    print("\n=== T1. Forgot password — valid account ===")
    r = _post("/auth/forgot-password", {"email": DEMO_EMAIL})
    ok = r.status_code == 200
    log("T1.status_200", ok, f"status={r.status_code}")
    if not ok:
        return False
    try:
        body = r.json()
    except Exception:
        log("T1.json_body", False, f"not json: {r.text[:200]}")
        return False
    log("T1.ok_true", body.get("ok") is True, f"ok={body.get('ok')}")
    log("T1.has_message", isinstance(body.get("message"), str) and len(body.get("message")) > 0, f"message={body.get('message')!r}")

    # Check Mongo
    docs = asyncio.run(mongo_latest_reset(DEMO_EMAIL))
    found = False
    for d in docs:
        if d.get("used") is False and re.fullmatch(r"\d{6}", str(d.get("code", ""))):
            found = True
            break
    log("T1.mongo_row_exists", found,
        f"found_unused_6digit_row={found}, all_rows_for_email={len(docs)}, first_doc_keys={list(docs[0].keys()) if docs else []}")
    return True


def t2_forgot_unknown():
    print("\n=== T2. Forgot password — unknown email ===")
    bogus = "does-not-exist-xyz@nope.com"
    before = asyncio.run(mongo_count_resets(bogus))
    r = _post("/auth/forgot-password", {"email": bogus})
    log("T2.status_200", r.status_code == 200, f"status={r.status_code}")
    try:
        body = r.json()
    except Exception:
        log("T2.json_body", False, f"not json: {r.text[:200]}")
        return
    log("T2.ok_true", body.get("ok") is True, f"body={body}")
    log("T2.has_message", isinstance(body.get("message"), str) and len(body.get("message")) > 0, f"msg={body.get('message')!r}")
    after = asyncio.run(mongo_count_resets(bogus))
    log("T2.no_new_row", after == before, f"before={before} after={after}")


def t3_reset_wrong_code():
    print("\n=== T3. Reset with wrong code ===")
    r = _post("/auth/reset-password", {
        "email": DEMO_EMAIL,
        "code": "000000",
        "new_password": "abcdef123",
    })
    log("T3.status_400", r.status_code == 400, f"status={r.status_code} body={r.text[:200]}")
    try:
        body = r.json()
    except Exception:
        body = {}
    detail = str(body.get("detail", ""))
    log("T3.detail_mentions_invalid_or_expired",
        "Invalid or expired reset code" in detail,
        f"detail={detail!r}")


def _read_current_code():
    docs = asyncio.run(mongo_latest_reset(DEMO_EMAIL))
    for d in docs:
        if d.get("used") is False and re.fullmatch(r"\d{6}", str(d.get("code", ""))):
            return str(d["code"])
    return None


def t4_happy_path():
    print("\n=== T4. Happy-path reset ===")
    # a) forgot
    r = _post("/auth/forgot-password", {"email": DEMO_EMAIL})
    log("T4a.forgot_200", r.status_code == 200, f"status={r.status_code}")

    # b) read code
    code = _read_current_code()
    log("T4b.code_found", code is not None and re.fullmatch(r"\d{6}", code) is not None,
        f"code={code!r}")
    if not code:
        return

    # c) reset
    r = _post("/auth/reset-password", {
        "email": DEMO_EMAIL, "code": code, "new_password": "newpass123",
    })
    log("T4c.reset_200", r.status_code == 200, f"status={r.status_code} body={r.text[:200]}")
    try:
        body = r.json()
    except Exception:
        body = {}
    shape_ok = (
        isinstance(body.get("access_token"), str)
        and isinstance(body.get("token_type"), str)
        and isinstance(body.get("user"), dict)
    )
    log("T4c.tokenout_shape", shape_ok,
        f"keys={list(body.keys()) if isinstance(body, dict) else type(body)} user_keys={list(body.get('user', {}).keys()) if isinstance(body.get('user'), dict) else None}")

    # d) login with old pw -> 401
    r = _post("/auth/login", {"email": DEMO_EMAIL, "password": DEMO_PASSWORD_ORIG})
    log("T4d.old_pw_401", r.status_code == 401, f"status={r.status_code} body={r.text[:200]}")

    # e) login with new pw -> 200
    r = _post("/auth/login", {"email": DEMO_EMAIL, "password": "newpass123"})
    log("T4e.new_pw_200", r.status_code == 200, f"status={r.status_code}")

    # f) cleanup — restore demo123
    r = _post("/auth/forgot-password", {"email": DEMO_EMAIL})
    log("T4f.cleanup_forgot_200", r.status_code == 200, f"status={r.status_code}")
    code2 = _read_current_code()
    log("T4f.cleanup_code_found", code2 is not None, f"code={code2!r}")
    if not code2:
        return
    r = _post("/auth/reset-password", {
        "email": DEMO_EMAIL, "code": code2, "new_password": DEMO_PASSWORD_ORIG,
    })
    log("T4f.cleanup_reset_200", r.status_code == 200, f"status={r.status_code} body={r.text[:200]}")
    r = _post("/auth/login", {"email": DEMO_EMAIL, "password": DEMO_PASSWORD_ORIG})
    log("T4f.login_demo123_200", r.status_code == 200, f"status={r.status_code}")


def t5_validation():
    print("\n=== T5. Validation ===")
    # Short password (len 3)
    r = _post("/auth/reset-password", {
        "email": DEMO_EMAIL, "code": "123456", "new_password": "abc",
    })
    log("T5.short_pw_400", r.status_code == 400, f"status={r.status_code} body={r.text[:200]}")
    try:
        detail = str(r.json().get("detail", ""))
    except Exception:
        detail = ""
    log("T5.short_pw_detail",
        "Password must be at least 6 characters long." in detail,
        f"detail={detail!r}")

    # Non 6-digit code (len 5)
    r = _post("/auth/reset-password", {
        "email": DEMO_EMAIL, "code": "12345", "new_password": "abcdef123",
    })
    log("T5.bad_code_400", r.status_code == 400, f"status={r.status_code} body={r.text[:200]}")
    try:
        detail = str(r.json().get("detail", ""))
    except Exception:
        detail = ""
    log("T5.bad_code_detail",
        "The reset code must be a 6-digit number." in detail,
        f"detail={detail!r}")


def t6_regression():
    print("\n=== T6. Regression ===")
    r = _post("/auth/login", {"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    log("T6.admin_login_200", r.status_code == 200, f"status={r.status_code}")
    try:
        token = r.json().get("access_token")
    except Exception:
        token = None
    if not token:
        log("T6.admin_token", False, f"no token: {r.text[:200]}")
        return
    r = _get("/admin/stats", token=token)
    log("T6.admin_stats_200", r.status_code == 200, f"status={r.status_code}")
    if r.status_code == 200:
        try:
            body = r.json()
        except Exception:
            body = {}
        log("T6.admin_stats_shape",
            isinstance(body.get("users"), dict) and "appointments" in body,
            f"keys={list(body.keys()) if isinstance(body, dict) else type(body)}")


def main():
    print(f"API = {API}")
    print(f"MONGO = {MONGO_URL} / {DB_NAME}")
    t1_forgot_valid()
    t2_forgot_unknown()
    t3_reset_wrong_code()
    t4_happy_path()
    t5_validation()
    t6_regression()

    print("\n" + "=" * 60)
    pa = sum(1 for _, ok, _ in results if ok)
    fa = sum(1 for _, ok, _ in results if not ok)
    print(f"SUMMARY: {pa} passed, {fa} failed")
    if fa:
        print("\nFailed:")
        for name, ok, detail in results:
            if not ok:
                print(f"  - {name}: {detail}")
    return 0 if fa == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
