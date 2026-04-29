"""Backend regression for WebSocket notifications powering the push UrgencyBanner.

Verifies that the existing /api/services/{id}/status flow + /api/admin/broadcast
produce the urgent notification types and push them in real time over
/api/ws/notifications so the frontend banner has data to render.
"""
import asyncio
import json
import os
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import requests
import websockets

PUBLIC = "https://wait-status-live.preview.emergentagent.com"
API = f"{PUBLIC}/api"
WS_BASE = PUBLIC.replace("https://", "wss://").replace("http://", "ws://")

CUSTOMER = ("demo@queuelive.com", "demo123")
DOCTOR = ("doctor@queuelive.com", "doctor123")
ADMIN = ("admin@queuelive.com", "admin123")
SERVICE_ID = "svc_demo_clinic"

results = []


def step(name, ok, detail=""):
    tag = "PASS" if ok else "FAIL"
    results.append((name, ok, detail))
    print(f"[{tag}] {name}: {detail}")


def login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=15)
    assert r.status_code == 200, f"login {email}: {r.status_code} {r.text}"
    j = r.json()
    return j["access_token"], j["user"]


def set_status(doctor_token, status):
    return requests.post(
        f"{API}/services/{SERVICE_ID}/status",
        json={"status": status},
        headers={"Authorization": f"Bearer {doctor_token}"},
        timeout=15,
    )


def get_notifications(token):
    r = requests.get(
        f"{API}/notifications",
        headers={"Authorization": f"Bearer {token}"},
        timeout=15,
    )
    return r


def find_notification_for_service(notifs, types, after_iso=None):
    """Return first notification whose type is in `types` and is for our service."""
    for n in notifs:
        if n.get("type") not in types:
            continue
        d = n.get("data") or {}
        if d.get("service_id") != SERVICE_ID:
            continue
        if after_iso:
            ca = n.get("created_at")
            if ca and ca < after_iso:
                continue
        return n
    return None


def book_active_appointment(customer_token):
    """Make sure the demo customer has an active scheduled appointment so
    create_notification will fire on status change."""
    # IST today + 7
    ist_now = datetime.now(ZoneInfo("Asia/Kolkata"))
    target = (ist_now + timedelta(days=7)).strftime("%Y-%m-%d")
    body = {
        "service_id": SERVICE_ID,
        "scheduled_date": target,
        "scheduled_time": "10:00",
    }
    r = requests.post(
        f"{API}/appointments",
        json=body,
        headers={"Authorization": f"Bearer {customer_token}"},
        timeout=15,
    )
    if r.status_code != 200:
        print(f"   booking failed: {r.status_code} {r.text}")
        return None
    return r.json()


def cancel_appointment(customer_token, appt_id):
    try:
        requests.delete(
            f"{API}/appointments/{appt_id}",
            headers={"Authorization": f"Bearer {customer_token}"},
            timeout=10,
        )
    except Exception:
        pass


async def ws_collect(token, duration_s, action_fn=None):
    """Connect WS; collect frames for `duration_s` seconds. If action_fn
    provided, run it after `hello` frame received."""
    url = f"{WS_BASE}/api/ws/notifications?token={token}"
    frames = []
    try:
        async with websockets.connect(url, open_timeout=10, close_timeout=5) as ws:
            # First frame must be hello
            try:
                first = await asyncio.wait_for(ws.recv(), timeout=5)
                frames.append(json.loads(first))
            except asyncio.TimeoutError:
                return frames

            if action_fn is not None:
                # fire action without blocking the listener
                loop = asyncio.get_event_loop()
                loop.run_in_executor(None, action_fn)

            try:
                end = asyncio.get_event_loop().time() + duration_s
                while asyncio.get_event_loop().time() < end:
                    rem = max(0.1, end - asyncio.get_event_loop().time())
                    try:
                        msg = await asyncio.wait_for(ws.recv(), timeout=rem)
                        frames.append(json.loads(msg))
                    except asyncio.TimeoutError:
                        break
            except Exception as e:
                print(f"   ws recv loop exited: {e}")
    except Exception as e:
        print(f"   ws connect error: {e}")
    return frames


async def main():
    print(f"Public URL: {PUBLIC}")
    # Step 1: customer login
    cust_token, cust_user = login(*CUSTOMER)
    step("Step 1 — customer login", True, f"user_id={cust_user['user_id']}")

    # Step 2: doctor login
    doc_token, _ = login(*DOCTOR)
    step("Step 2 — doctor login", True, "doctor token acquired")

    # Ensure clean baseline: service running
    r = set_status(doc_token, "running")
    if r.status_code != 200:
        step("Setup — set service running", False, f"{r.status_code} {r.text}")

    # Pre-create an ACTIVE customer appointment so notifications fire on status changes
    appt = book_active_appointment(cust_token)
    if not appt:
        step("Setup — book active appointment for customer", False,
             "needed for queue_* notifications to fire")
    else:
        step("Setup — book active appointment for customer", True,
             f"appt_id={appt['appointment_id']} status={appt.get('status')}")
    appt_id = appt["appointment_id"] if appt else None

    # Capture timestamp BEFORE step 3
    t_before_pause = datetime.now(timezone.utc).isoformat()

    # Step 3: doctor sets paused
    r = set_status(doc_token, "paused")
    ok3 = r.status_code == 200
    step("Step 3 — POST /services/svc_demo_clinic/status paused", ok3,
         f"status={r.status_code} body.status={r.json().get('status') if ok3 else r.text}")

    # Verify notification row queue_paused
    rn = get_notifications(cust_token)
    if rn.status_code == 200:
        notifs = rn.json().get("notifications", [])
        n = find_notification_for_service(notifs, {"queue_paused"}, after_iso=t_before_pause)
        if appt_id:
            step("Step 3.verify — queue_paused row exists for customer", n is not None,
                 f"title={(n or {}).get('title')!r}")
        else:
            step("Step 3.verify — endpoint succeeded (no active appt to verify against)",
                 ok3, "skipped row check")

    # Step 4: back to running
    t_before_run = datetime.now(timezone.utc).isoformat()
    r = set_status(doc_token, "running")
    ok4 = r.status_code == 200
    step("Step 4 — POST /services/svc_demo_clinic/status running", ok4,
         f"status={r.status_code}")

    rn = get_notifications(cust_token)
    if rn.status_code == 200:
        notifs = rn.json().get("notifications", [])
        n = find_notification_for_service(notifs, {"queue_started"}, after_iso=t_before_run)
        if appt_id:
            step("Step 4.verify — queue_started row exists for customer",
                 n is not None,
                 f"title={(n or {}).get('title')!r}")
        else:
            step("Step 4.verify — endpoint succeeded (no active appt to verify against)",
                 ok4, "skipped row check")

    # Step 5: WS connects, expect hello frame with unread_count
    print("Step 5 — connecting WS to /api/ws/notifications...")
    hello_frames = await ws_collect(cust_token, duration_s=2)
    hello = hello_frames[0] if hello_frames else None
    ok5 = bool(hello and hello.get("type") == "hello" and "unread_count" in hello)
    step("Step 5 — WS hello frame received with unread_count", ok5,
         f"first_frame={hello}")

    # Step 6: toggle paused → running while WS is connected.
    # Do this in two phases:
    #   (a) connect WS, schedule pause within the connection lifetime
    #   (b) connect WS, schedule resume within the connection lifetime
    # Each lifetime ~7s. We need a real live notification to arrive on the wire.
    # Service is currently 'running'.

    print("Step 6a — listening on WS while doctor PAUSES service...")
    def trigger_pause():
        try:
            r2 = set_status(doc_token, "paused")
            print(f"   trigger pause http={r2.status_code}")
        except Exception as e:
            print(f"   trigger pause err: {e}")

    frames_a = await ws_collect(cust_token, duration_s=8, action_fn=trigger_pause)
    push_a = [f for f in frames_a if f.get("type") == "notification"]
    n_a = next((f for f in push_a if (f.get("data") or {}).get("type") in
                {"queue_paused", "queue_offline", "queue_started"}), None)
    ok6a = n_a is not None and (n_a.get("data") or {}).get("type") == "queue_paused"
    step("Step 6a — WS push frame received for queue_paused", ok6a,
         f"frames={len(frames_a)} pushes={len(push_a)} sample={n_a}")

    print("Step 6b — listening on WS while doctor RESUMES service...")
    def trigger_resume():
        try:
            r2 = set_status(doc_token, "running")
            print(f"   trigger resume http={r2.status_code}")
        except Exception as e:
            print(f"   trigger resume err: {e}")

    frames_b = await ws_collect(cust_token, duration_s=8, action_fn=trigger_resume)
    push_b = [f for f in frames_b if f.get("type") == "notification"]
    n_b = next((f for f in push_b if (f.get("data") or {}).get("type") in
                {"queue_paused", "queue_offline", "queue_started"}), None)
    ok6b = n_b is not None and (n_b.get("data") or {}).get("type") == "queue_started"
    step("Step 6b — WS push frame received for queue_started", ok6b,
         f"frames={len(frames_b)} pushes={len(push_b)} sample={n_b}")

    # Step 7: admin broadcast → expect WS frame with type=broadcast
    print("Step 7 — admin broadcast over WS...")
    admin_token, _ = login(*ADMIN)

    bcast_title = f"WS Test broadcast {datetime.now(timezone.utc).strftime('%H%M%S')}"

    def trigger_broadcast():
        try:
            r2 = requests.post(
                f"{API}/admin/broadcast",
                json={"role": "all", "title": bcast_title, "message": "Hello world"},
                headers={"Authorization": f"Bearer {admin_token}"},
                timeout=15,
            )
            print(f"   broadcast http={r2.status_code} body={r2.text[:120]}")
        except Exception as e:
            print(f"   broadcast err: {e}")

    frames_c = await ws_collect(cust_token, duration_s=8, action_fn=trigger_broadcast)
    push_c = [f for f in frames_c if f.get("type") == "notification"]
    n_c = next((f for f in push_c if (f.get("data") or {}).get("type") == "broadcast"
                and (f.get("data") or {}).get("title") == bcast_title), None)
    ok7 = n_c is not None
    step("Step 7 — WS broadcast frame received", ok7,
         f"frames={len(frames_c)} pushes={len(push_c)} sample={n_c}")

    # Cleanup: ensure service running, cancel appointment
    set_status(doc_token, "running")
    if appt_id:
        cancel_appointment(cust_token, appt_id)

    # Summary
    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\n=== {passed}/{total} steps PASS ===")
    for n, ok, d in results:
        print(f"  {'OK ' if ok else 'NOK'} {n}")
    return passed == total


if __name__ == "__main__":
    success = asyncio.run(main())
    raise SystemExit(0 if success else 1)
