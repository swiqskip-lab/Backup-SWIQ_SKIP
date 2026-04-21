"""
Backend regression + new feature tests for SWIQ.
Covers:
  Part A — Notification system (REST + WS)
  Part B — Admin broadcast
  Part C — CSV export
  Part D — Regression (book/cancel, subscription/mine, /ws/queue, admin stats, availability RBAC)
"""
import os
import asyncio
import json
import time as _time
from datetime import datetime, timezone, timedelta
from typing import Dict, List, Tuple

import httpx
import websockets

BASE = os.environ.get("BASE_URL", "https://wait-status-live.preview.emergentagent.com").rstrip("/")
API = f"{BASE}/api"

if BASE.startswith("https://"):
    WS_BASE = "wss://" + BASE[len("https://"):]
elif BASE.startswith("http://"):
    WS_BASE = "ws://" + BASE[len("http://"):]
else:
    WS_BASE = BASE

ADMIN = ("admin@queuelive.com", "admin123")
DOCTOR = ("doctor@queuelive.com", "doctor123")
DEMO = ("demo@queuelive.com", "demo123")
STYLIST = ("stylist@queuelive.com", "stylist123")

SVC_CLINIC = "svc_demo_clinic"

PASS = "\033[32m[PASS]\033[0m"
FAIL = "\033[31m[FAIL]\033[0m"

results: List[Dict] = []


def rec(name: str, ok: bool, info: str = ""):
    results.append({"name": name, "ok": ok, "info": info})
    icon = PASS if ok else FAIL
    print(f"{icon} {name} :: {info}")


async def login(client: httpx.AsyncClient, email: str, password: str) -> str:
    r = await client.post(f"{API}/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, f"login failed for {email}: {r.status_code} {r.text}"
    return r.json()["access_token"]


def H(token: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def list_notifications(client: httpx.AsyncClient, token: str) -> Dict:
    r = await client.get(f"{API}/notifications", headers=H(token))
    assert r.status_code == 200, f"list_notif {r.status_code} {r.text}"
    return r.json()


async def pick_future_slot(client: httpx.AsyncClient, svc_id: str, token: str,
                           exclude: Tuple[str, str] = None) -> Tuple[str, str]:
    today = datetime.now(timezone.utc).date()
    for d_off in range(1, 20):
        date = (today + timedelta(days=d_off)).isoformat()
        r = await client.get(f"{API}/services/{svc_id}/slots",
                             params={"date": date}, headers=H(token))
        if r.status_code != 200:
            continue
        js = r.json()
        if not js.get("available"):
            continue
        for s in js.get("slots") or []:
            if s.get("available") and not s.get("booked") and not s.get("blocked"):
                if exclude and (date, s["time"]) == exclude:
                    continue
                return date, s["time"]
    raise RuntimeError("No free slot in next 20 days")


async def run():
    async with httpx.AsyncClient(timeout=30.0) as client:
        admin_tok = await login(client, *ADMIN)
        doctor_tok = await login(client, *DOCTOR)
        demo_tok = await login(client, *DEMO)
        stylist_tok = await login(client, *STYLIST)  # noqa: F841

        # Ensure the clinic has availability so customer can book — enable Full day shift if all disabled
        svc = await client.get(f"{API}/services/{SVC_CLINIC}")
        if svc.status_code == 200:
            sj = svc.json()
            shifts = sj.get("shifts") or []
            if not any(s.get("enabled") for s in shifts):
                # Reset to single Full-day enabled shift, slot_minutes 15, no unavailable dates
                await client.post(f"{API}/services/{SVC_CLINIC}/availability",
                                  json={"shifts": [{"label": "Full day", "start": "09:00",
                                                    "end": "17:00", "enabled": True,
                                                    "slot_minutes": 15}],
                                        "slot_minutes": 15,
                                        "unavailable_dates": [],
                                        "unavailable_slots": {}},
                                  headers=H(doctor_tok))

        me_r = await client.get(f"{API}/auth/me", headers=H(demo_tok))
        demo_user_id = me_r.json().get("user_id") if me_r.status_code == 200 else None
        doc_me = await client.get(f"{API}/auth/me", headers=H(doctor_tok))
        doctor_user_id = doc_me.json().get("user_id") if doc_me.status_code == 200 else None
        rec("login/ids", bool(demo_user_id and doctor_user_id),
            f"demo={demo_user_id}, doctor={doctor_user_id}")

        # =========================================================
        # PART A — Notifications
        # =========================================================
        pre = await list_notifications(client, demo_tok)
        rec("A1 GET /notifications shape",
            isinstance(pre.get("notifications"), list) and isinstance(pre.get("unread_count"), int),
            f"count={len(pre['notifications'])}, unread={pre['unread_count']}")

        if len(pre["notifications"]) == 0:
            try:
                date_s, time_s = await pick_future_slot(client, SVC_CLINIC, demo_tok)
                rb = await client.post(f"{API}/appointments",
                                       json={"service_id": SVC_CLINIC, "scheduled_date": date_s,
                                             "scheduled_time": time_s, "phone": "+15551112222"},
                                       headers=H(demo_tok))
                if rb.status_code == 200:
                    aid = rb.json()["appointment_id"]
                    await client.delete(f"{API}/appointments/{aid}", headers=H(demo_tok))
                pre = await list_notifications(client, demo_tok)
            except Exception as e:
                rec("A1 seed booking for notif", False, str(e))
        rec("A1b has at least 1 notification",
            len(pre["notifications"]) >= 1, f"got {len(pre['notifications'])}")

        # A2 mark single read
        unread_items = [n for n in pre["notifications"] if not n.get("read")]
        if not unread_items:
            try:
                date_s, time_s = await pick_future_slot(client, SVC_CLINIC, demo_tok)
                rb = await client.post(f"{API}/appointments",
                                       json={"service_id": SVC_CLINIC, "scheduled_date": date_s,
                                             "scheduled_time": time_s, "phone": "+15551112222"},
                                       headers=H(demo_tok))
                if rb.status_code == 200:
                    aid = rb.json()["appointment_id"]
                    await client.delete(f"{API}/appointments/{aid}", headers=H(demo_tok))
            except Exception:
                pass
            pre = await list_notifications(client, demo_tok)
            unread_items = [n for n in pre["notifications"] if not n.get("read")]

        unread_before = pre["unread_count"]
        if unread_items:
            target = unread_items[0]
            r = await client.post(f"{API}/notifications/{target['notification_id']}/read",
                                  headers=H(demo_tok))
            post = await list_notifications(client, demo_tok)
            found = next((n for n in post["notifications"]
                          if n["notification_id"] == target["notification_id"]), None)
            ok = (r.status_code == 200
                  and found is not None and found.get("read") is True
                  and post["unread_count"] == max(0, unread_before - 1))
            rec("A2 mark single read decrements unread_count", ok,
                f"unread {unread_before}->{post['unread_count']}, read={found and found.get('read')}")
        else:
            rec("A2 mark single read", False, "no unread notification available")

        # A3 read-all
        r = await client.post(f"{API}/notifications/read-all", headers=H(demo_tok))
        post = await list_notifications(client, demo_tok)
        all_read = all(n.get("read") for n in post["notifications"])
        rec("A3 read-all marks all read",
            r.status_code == 200 and all_read and post["unread_count"] == 0,
            f"unread={post['unread_count']}, all_read={all_read}")

        # A4 delete
        if post["notifications"]:
            victim = post["notifications"][0]["notification_id"]
            before_len = len(post["notifications"])
            r = await client.delete(f"{API}/notifications/{victim}", headers=H(demo_tok))
            post2 = await list_notifications(client, demo_tok)
            still = any(n["notification_id"] == victim for n in post2["notifications"])
            rec("A4 DELETE /notifications/{id}",
                r.status_code == 200 and not still and len(post2["notifications"]) == before_len - 1,
                f"len {before_len}->{len(post2['notifications'])}, still_present={still}")
        else:
            rec("A4 DELETE /notifications/{id}", False, "no notification to delete")

        # A5 WS bad token -> close 1008
        try:
            ws_url = f"{WS_BASE}/api/ws/notifications?token=BAD"
            try:
                async with websockets.connect(ws_url, open_timeout=10) as w:
                    try:
                        await asyncio.wait_for(w.recv(), timeout=5)
                        rec("A5 WS bad token closes 1008", False, "server did not close")
                    except websockets.ConnectionClosed as cc:
                        rec("A5 WS bad token closes 1008", cc.code == 1008, f"code={cc.code}")
                    except asyncio.TimeoutError:
                        rec("A5 WS bad token closes 1008", False, "recv timeout (not closed)")
            except websockets.ConnectionClosed as cc:
                rec("A5 WS bad token closes 1008", cc.code == 1008, f"code={cc.code}")
        except Exception as e:
            rec("A5 WS bad token closes 1008", False, f"exc {type(e).__name__}: {e}")

        # A6 WS valid token -> hello
        try:
            ws_url = f"{WS_BASE}/api/ws/notifications?token={demo_tok}"
            async with websockets.connect(ws_url, open_timeout=10) as w:
                try:
                    msg = await asyncio.wait_for(w.recv(), timeout=5)
                    data = json.loads(msg)
                    ok = data.get("type") == "hello" and "unread_count" in data
                    rec("A6 WS valid token -> hello", ok, f"msg={data}")
                except asyncio.TimeoutError:
                    rec("A6 WS valid token -> hello", False, "no message in 5s")
        except Exception as e:
            rec("A6 WS valid token -> hello", False, f"exc {type(e).__name__}: {e}")

        # A7 Book -> both customer + owner get notifications
        cust_before = await list_notifications(client, demo_tok)  # noqa: F841
        staff_before = await list_notifications(client, doctor_tok)  # noqa: F841
        date_s, time_s = await pick_future_slot(client, SVC_CLINIC, demo_tok)
        rb = await client.post(f"{API}/appointments",
                               json={"service_id": SVC_CLINIC, "scheduled_date": date_s,
                                     "scheduled_time": time_s, "phone": "+15551112222"},
                               headers=H(demo_tok))
        if rb.status_code != 200:
            rec("A7 book appt", False, f"{rb.status_code} {rb.text}")
            return
        appt = rb.json()
        appt_id = appt["appointment_id"]
        await asyncio.sleep(0.3)
        cust_after = await list_notifications(client, demo_tok)
        staff_after = await list_notifications(client, doctor_tok)
        cust_new = [n for n in cust_after["notifications"]
                    if n.get("type") == "booking_confirmed"
                    and n.get("data", {}).get("appointment_id") == appt_id]
        staff_new = [n for n in staff_after["notifications"]
                     if n.get("type") == "booking_new"
                     and n.get("data", {}).get("appointment_id") == appt_id]
        rec("A7 customer gets booking_confirmed", len(cust_new) >= 1,
            f"matched={len(cust_new)}")
        rec("A7 owner gets booking_new", len(staff_new) >= 1,
            f"matched={len(staff_new)}")

        # A11 mock email log check
        await asyncio.sleep(0.3)
        email_ok = False
        for path in ("/var/log/supervisor/backend.err.log",
                     "/var/log/supervisor/backend.out.log"):
            try:
                with open(path, "r") as f:
                    tail = f.readlines()[-600:]
                if "[MOCK EMAIL]" in "".join(tail):
                    email_ok = True
                    break
            except Exception:
                pass
        rec("A11 server log contains [MOCK EMAIL]", email_ok, "")

        # A8 cancel by customer -> staff notif
        rc = await client.delete(f"{API}/appointments/{appt_id}", headers=H(demo_tok))
        await asyncio.sleep(0.3)
        staff_after = await list_notifications(client, doctor_tok)
        cancelled = [n for n in staff_after["notifications"]
                     if n.get("type") == "booking_cancelled_by_customer"
                     and n.get("data", {}).get("appointment_id") == appt_id]
        rec("A8 staff gets booking_cancelled_by_customer",
            rc.status_code == 200 and len(cancelled) >= 1,
            f"cancel_status={rc.status_code}, matched={len(cancelled)}")

        # A9 staff cancels -> customer notif
        date_s, time_s = await pick_future_slot(client, SVC_CLINIC, demo_tok)
        rb = await client.post(f"{API}/appointments",
                               json={"service_id": SVC_CLINIC, "scheduled_date": date_s,
                                     "scheduled_time": time_s, "phone": "+15551112222"},
                               headers=H(demo_tok))
        if rb.status_code != 200:
            rec("A9 create appt for staff-cancel", False, f"{rb.status_code} {rb.text}")
        else:
            appt_id2 = rb.json()["appointment_id"]
            rc = await client.delete(f"{API}/appointments/{appt_id2}", headers=H(doctor_tok))
            await asyncio.sleep(0.3)
            cust_after = await list_notifications(client, demo_tok)
            cbs = [n for n in cust_after["notifications"]
                   if n.get("type") == "booking_cancelled_by_staff"
                   and n.get("data", {}).get("appointment_id") == appt_id2]
            rec("A9 customer gets booking_cancelled_by_staff",
                rc.status_code == 200 and len(cbs) >= 1,
                f"cancel_status={rc.status_code}, matched={len(cbs)}")

        # A10 reschedule by customer -> staff notif
        date_s, time_s = await pick_future_slot(client, SVC_CLINIC, demo_tok)
        rb = await client.post(f"{API}/appointments",
                               json={"service_id": SVC_CLINIC, "scheduled_date": date_s,
                                     "scheduled_time": time_s, "phone": "+15551112222"},
                               headers=H(demo_tok))
        if rb.status_code != 200:
            rec("A10 create appt for reschedule", False, f"{rb.status_code} {rb.text}")
        else:
            appt_id3 = rb.json()["appointment_id"]
            try:
                new_date, new_time = await pick_future_slot(
                    client, SVC_CLINIC, demo_tok, exclude=(date_s, time_s))
            except Exception:
                new_date, new_time = date_s, time_s
            rr = await client.post(f"{API}/appointments/{appt_id3}/reschedule",
                                   json={"scheduled_date": new_date,
                                         "scheduled_time": new_time},
                                   headers=H(demo_tok))
            await asyncio.sleep(0.3)
            staff_after = await list_notifications(client, doctor_tok)
            resched = [n for n in staff_after["notifications"]
                       if n.get("type") == "booking_rescheduled"
                       and n.get("data", {}).get("appointment_id") == appt_id3]
            rec("A10 staff gets booking_rescheduled",
                rr.status_code == 200 and len(resched) >= 1,
                f"reschedule_status={rr.status_code}, matched={len(resched)}")
            await client.delete(f"{API}/appointments/{appt_id3}", headers=H(demo_tok))

        # =========================================================
        # PART B — Admin broadcast
        # =========================================================
        title_all = f"SWIQ Test All {int(_time.time())}"
        rb = await client.post(f"{API}/admin/broadcast",
                               json={"role": "all", "title": title_all, "message": "Hi"},
                               headers=H(admin_tok))
        ok = rb.status_code == 200 and rb.json().get("ok") is True and rb.json().get("sent", 0) > 0
        rec("B12 POST /admin/broadcast role=all",
            ok, f"{rb.status_code} {rb.json() if rb.status_code == 200 else rb.text}")

        await asyncio.sleep(0.3)
        cust_after = await list_notifications(client, demo_tok)
        found_bc = [n for n in cust_after["notifications"]
                    if n.get("type") == "broadcast" and n.get("title") == title_all]
        rec("B13 Customer sees broadcast w/ matching title",
            len(found_bc) >= 1, f"matched={len(found_bc)}")

        title_cust = f"SWIQ Test CustOnly {int(_time.time())}"
        rb = await client.post(f"{API}/admin/broadcast",
                               json={"role": "customer", "title": title_cust, "message": "Hi"},
                               headers=H(admin_tok))
        await asyncio.sleep(0.3)
        cust_post = await list_notifications(client, demo_tok)
        staff_post = await list_notifications(client, doctor_tok)
        cust_has = any(n.get("type") == "broadcast" and n.get("title") == title_cust
                       for n in cust_post["notifications"])
        staff_has = any(n.get("type") == "broadcast" and n.get("title") == title_cust
                        for n in staff_post["notifications"])
        rec("B14 role=customer only hits customers",
            rb.status_code == 200 and cust_has and not staff_has,
            f"cust_has={cust_has}, staff_has={staff_has}")

        rb = await client.post(f"{API}/admin/broadcast",
                               json={"role": "all", "title": "x", "message": "x"},
                               headers=H(doctor_tok))
        rec("B15 non-admin broadcast -> 403",
            rb.status_code == 403, f"status={rb.status_code}")

        # =========================================================
        # PART C — CSV export
        # =========================================================
        r = await client.get(f"{API}/admin/export/customers.csv", headers=H(admin_tok))
        ct = r.headers.get("content-type", "")
        first_line = r.text.splitlines()[0] if r.text else ""
        expected = ["user_id", "name", "email", "phone", "address", "appointment_count", "created_at"]
        rec("C16 customers.csv header + CT",
            r.status_code == 200 and "text/csv" in ct and all(c in first_line for c in expected),
            f"status={r.status_code}, ct={ct}, header={first_line[:150]}")

        r = await client.get(f"{API}/admin/export/clients.csv", headers=H(admin_tok))
        lines = r.text.splitlines() if r.status_code == 200 else []
        header2 = lines[0] if lines else ""
        rec("C17 clients.csv has service_name + data rows",
            r.status_code == 200 and "text/csv" in r.headers.get("content-type", "")
            and "service_name" in header2 and len(lines) >= 2,
            f"status={r.status_code}, rows={max(0, len(lines)-1)}, header={header2[:150]}")

        r = await client.get(f"{API}/admin/export/appointments.csv", headers=H(admin_tok))
        lines = r.text.splitlines() if r.status_code == 200 else []
        header3 = lines[0] if lines else ""
        must = ["appointment_id", "service_name", "user_name", "status", "scheduled_date", "scheduled_time"]
        rec("C18 appointments.csv header + data rows",
            r.status_code == 200 and "text/csv" in r.headers.get("content-type", "")
            and all(c in header3 for c in must) and len(lines) >= 2,
            f"status={r.status_code}, rows={max(0, len(lines)-1)}, header={header3[:150]}")

        r = await client.get(f"{API}/admin/export/customers.csv", headers=H(doctor_tok))
        rec("C19 non-admin export -> 403", r.status_code == 403, f"status={r.status_code}")

        r = await client.get(f"{API}/admin/export/foo.csv", headers=H(admin_tok))
        rec("C20 invalid kind -> 400", r.status_code == 400, f"status={r.status_code}")

        # =========================================================
        # PART D — Regression
        # =========================================================
        date_s, time_s = await pick_future_slot(client, SVC_CLINIC, demo_tok)
        rb = await client.post(f"{API}/appointments",
                               json={"service_id": SVC_CLINIC, "scheduled_date": date_s,
                                     "scheduled_time": time_s, "phone": "+15551112222"},
                               headers=H(demo_tok))
        ap = rb.json() if rb.status_code == 200 else {}
        keys_ok = all(k in ap for k in ["appointment_id", "service_id", "user_id", "status", "queue_number"])
        rec("D21 book appt returns Appointment",
            rb.status_code == 200 and keys_ok,
            f"status={rb.status_code}, keys_ok={keys_ok}")
        if rb.status_code == 200:
            await client.delete(f"{API}/appointments/{ap['appointment_id']}", headers=H(demo_tok))

        r = await client.get(f"{API}/subscription/mine", headers=H(doctor_tok))
        js = r.json() if r.status_code == 200 else {}
        rec("D22 /subscription/mine (doctor)",
            r.status_code == 200 and "applicable" in js,
            f"status={r.status_code}, keys={list(js.keys())[:8]}")

        try:
            ws_url = f"{WS_BASE}/api/ws/queue/{SVC_CLINIC}"
            async with websockets.connect(ws_url, open_timeout=10) as w:
                msg = await asyncio.wait_for(w.recv(), timeout=5)
                d = json.loads(msg)
                rec("D23 /ws/queue initial snapshot",
                    d.get("type") == "queue_update" and "data" in d,
                    f"type={d.get('type')}")
        except Exception as e:
            rec("D23 /ws/queue initial snapshot", False, f"{type(e).__name__}: {e}")

        r = await client.get(f"{API}/admin/stats", headers=H(admin_tok))
        js = r.json() if r.status_code == 200 else {}
        has_shape = isinstance(js.get("users"), dict) and isinstance(js.get("appointments"), dict)
        rec("D24 /admin/stats returns shape",
            r.status_code == 200 and has_shape,
            f"status={r.status_code}, users_keys={list(js.get('users', {}).keys())[:5]}")

        r = await client.post(f"{API}/services/{SVC_CLINIC}/availability",
                              json={"name": "City Health Clinic"}, headers=H(doctor_tok))
        rec("D25a Owner PATCH availability",
            r.status_code == 200, f"status={r.status_code}")

        import random
        asst_email = f"tester_asst_{random.randint(1000, 9999)}@queuelive.com"
        r = await client.post(f"{API}/admin/users",
                              json={"name": "Assistant Test", "email": asst_email,
                                    "password": "asstpass123", "role": "staff",
                                    "staff_role": "assistant", "service_id": SVC_CLINIC},
                              headers=H(admin_tok))
        if r.status_code != 200:
            rec("D25b (assistant created)", False, f"{r.status_code} {r.text}")
        else:
            asst_id = r.json().get("user_id")
            asst_tok = await login(client, asst_email, "asstpass123")
            r2 = await client.post(f"{API}/services/{SVC_CLINIC}/availability",
                                   json={"name": "Hacked by assistant"},
                                   headers=H(asst_tok))
            rec("D25b Assistant PATCH availability -> 403",
                r2.status_code == 403, f"status={r2.status_code}")
            await client.delete(f"{API}/admin/users/{asst_id}", headers=H(admin_tok))


def main():
    asyncio.run(run())
    total = len(results)
    passed = sum(1 for r in results if r["ok"])
    failed = total - passed
    print("\n" + "=" * 70)
    print(f"TOTAL: {total}  |  PASS: {passed}  |  FAIL: {failed}")
    print("=" * 70)
    if failed:
        print("FAILURES:")
        for r in results:
            if not r["ok"]:
                print(f"  - {r['name']}: {r['info']}")


if __name__ == "__main__":
    main()
