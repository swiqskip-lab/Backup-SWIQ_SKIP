"""Backend regression + new feature test — doctor analytics and assistant management.

Covers review request Parts A–D (2026-04-22):
  A) GET /api/staff/analytics  (doctor-only)
  B) /api/staff/assistants CRUD (doctor-only)
  C) Authorization tightening — assistant (nurse) blocked from owner-only endpoints
  D) Existing regression: login, book, notifications, CSV export
"""
import os, uuid, sys
import requests

BASE = os.environ.get("BACKEND_URL", "https://wait-status-live.preview.emergentagent.com") + "/api"

PASS = "[PASS]"
FAIL = "[FAIL]"
INFO = "[INFO]"

results = []

def record(ok, label, detail=""):
    results.append((ok, label, detail))
    print(f"{PASS if ok else FAIL} {label}" + (f" :: {detail}" if detail else ""))

def login(email, password):
    r = requests.post(f"{BASE}/auth/login", json={"email": email, "password": password}, timeout=30)
    r.raise_for_status()
    j = r.json()
    return j["access_token"], j["user"]

def hdr(tok):
    return {"Authorization": f"Bearer {tok}"}


def main():
    # --- Login everyone ---
    print(f"\n{INFO} === Logging in test users ===")
    try:
        admin_tok, admin_u = login("admin@queuelive.com", "admin123")
        doctor_tok, doctor_u = login("doctor@queuelive.com", "doctor123")
        customer_tok, customer_u = login("demo@queuelive.com", "demo123")
        record(True, "15. Login admin/doctor/customer",
               f"admin={admin_u['user_id'][:12]} doctor={doctor_u['user_id'][:12]}")
    except Exception as e:
        record(False, "15. Login admin/doctor/customer", str(e))
        return 1

    # Ensure nurse exists (assistant). If not, create via doctor's POST /staff/assistants
    nurse_tok = None
    try:
        nurse_tok, nurse_u = login("nurse@queuelive.com", "nurse123")
        record(True, "15b. Nurse (assistant) login", f"nurse={nurse_u['user_id'][:12]}")
    except Exception:
        r = requests.post(f"{BASE}/staff/assistants", headers=hdr(doctor_tok),
                          json={"name": "Nurse Patel", "email": "nurse@queuelive.com",
                                "password": "nurse123", "phone": "+91-98000-11111"}, timeout=30)
        if r.status_code == 200:
            nurse_tok, nurse_u = login("nurse@queuelive.com", "nurse123")
            record(True, "15b. Nurse (assistant) created + login", f"nurse={nurse_u['user_id'][:12]}")
        else:
            record(False, "15b. Nurse (assistant) create/login",
                   f"status={r.status_code} body={r.text}")
            return 1

    doctor_service_id = doctor_u.get("service_id") or "svc_demo_clinic"

    # =============================================================
    # PART A — Doctor analytics
    # =============================================================
    print(f"\n{INFO} === PART A — Doctor analytics ===")
    r = requests.get(f"{BASE}/staff/analytics?days=14", headers=hdr(doctor_tok), timeout=30)
    try:
        j = r.json()
        assert r.status_code == 200, f"status={r.status_code}"
        for k in ("daily", "by_status", "hour_heatmap", "top_customers", "cancel_reasons", "totals"):
            assert k in j, f"missing key {k}"
        assert isinstance(j["daily"], list) and len(j["daily"]) == 14, f"daily len={len(j['daily'])}"
        for key in ("booked", "completed", "cancelled", "pending"):
            assert key in j["totals"], f"totals missing {key}"
        assert isinstance(j["hour_heatmap"], dict), "hour_heatmap not dict"
        assert isinstance(j["top_customers"], list), "top_customers not list"
        assert isinstance(j["cancel_reasons"], list), "cancel_reasons not list"
        record(True, "A1. GET /staff/analytics?days=14 (doctor) shape",
               f"daily=14 totals={j['totals']}")
    except Exception as e:
        record(False, "A1. GET /staff/analytics?days=14 (doctor) shape",
               f"{e} :: body={r.text[:200]}")

    r = requests.get(f"{BASE}/staff/analytics?days=14", headers=hdr(nurse_tok), timeout=30)
    ok = r.status_code == 403 and "doctor" in r.text.lower()
    record(ok, "A2. /staff/analytics as nurse -> 403 Doctor-only",
           f"status={r.status_code} body={r.text[:200]}")

    r = requests.get(f"{BASE}/staff/analytics?days=14", headers=hdr(customer_tok), timeout=30)
    record(r.status_code == 403, "A3. /staff/analytics as customer -> 403",
           f"status={r.status_code}")

    # =============================================================
    # PART B — Assistants CRUD
    # =============================================================
    print(f"\n{INFO} === PART B — Assistants CRUD ===")
    r = requests.get(f"{BASE}/staff/assistants", headers=hdr(doctor_tok), timeout=30)
    ok = False
    detail = f"status={r.status_code}"
    if r.status_code == 200:
        arr = r.json()
        emails = [a.get("email") for a in arr]
        ok = "nurse@queuelive.com" in emails
        detail = f"count={len(arr)} emails={emails}"
    record(ok, "B4. GET /staff/assistants (doctor) includes nurse", detail)

    new_email = f"assistant+{uuid.uuid4().hex[:8]}@queuelive.com"
    r = requests.post(f"{BASE}/staff/assistants", headers=hdr(doctor_tok),
                      json={"name": "Nurse Quick", "email": new_email,
                            "password": "quick123", "phone": "+91-98000-22222"}, timeout=30)
    created_id = None
    if r.status_code == 200:
        j = r.json()
        created_id = j.get("user_id")
        ok = (bool(created_id) and j.get("staff_role") == "assistant"
              and j.get("service_id") == doctor_service_id)
        record(ok, "B5. POST /staff/assistants create new assistant",
               f"user_id={created_id} staff_role={j.get('staff_role')} service_id={j.get('service_id')}")
    else:
        record(False, "B5. POST /staff/assistants create new assistant",
               f"status={r.status_code} body={r.text}")

    r = requests.post(f"{BASE}/staff/assistants", headers=hdr(doctor_tok),
                      json={"name": "Dup", "email": new_email, "password": "quick123"}, timeout=30)
    ok = r.status_code == 400 and "already" in r.text.lower()
    record(ok, "B6. POST /staff/assistants duplicate email -> 400",
           f"status={r.status_code} body={r.text[:200]}")

    if created_id:
        r = requests.delete(f"{BASE}/staff/assistants/{created_id}", headers=hdr(doctor_tok), timeout=30)
        record(r.status_code == 200, "B7. DELETE /staff/assistants/{id} (doctor)",
               f"status={r.status_code} body={r.text[:200]}")
        r2 = requests.get(f"{BASE}/staff/assistants", headers=hdr(doctor_tok), timeout=30)
        still_there = any(a.get("user_id") == created_id for a in r2.json())
        record(not still_there, "B7b. Deleted assistant no longer in listing",
               f"still_there={still_there}")
    else:
        record(False, "B7. DELETE /staff/assistants/{id}", "no created_id available")

    r = requests.get(f"{BASE}/staff/assistants", headers=hdr(customer_tok), timeout=30)
    record(r.status_code == 403, "B8a. GET /staff/assistants (customer) -> 403",
           f"status={r.status_code}")
    r = requests.get(f"{BASE}/staff/assistants", headers=hdr(nurse_tok), timeout=30)
    record(r.status_code == 403, "B8b. GET /staff/assistants (nurse) -> 403",
           f"status={r.status_code}")

    # =============================================================
    # PART C — Authorization tightening (owner_only)
    # Actual server paths (review request used different path names):
    #   POST /services/{id}/status              (review: /update-status)
    #   POST /services/{id}/call-next
    #   POST /services/{id}/walk-in             (review: /add-walkin)
    #   POST /services/{id}/complete/{appt_id}  (review: /appointments/{id}/complete)
    #   /appointments/{id}/skip                 (review: /skip) -> NOT REGISTERED
    # =============================================================
    print(f"\n{INFO} === PART C — Authorization (nurse 403, doctor 200) ===")
    sid = doctor_service_id

    for sub, st in [("a. pause", "paused"), ("b. resume", "running"), ("c. close", "closed")]:
        r = requests.post(f"{BASE}/services/{sid}/status", headers=hdr(nurse_tok),
                          json={"status": st}, timeout=30)
        record(r.status_code == 403, f"C9{sub}. POST /services/{{id}}/status ({st}) as nurse -> 403",
               f"status={r.status_code}")

    r = requests.post(f"{BASE}/services/{sid}/call-next", headers=hdr(nurse_tok), timeout=30)
    record(r.status_code == 403, "C10. POST /services/{id}/call-next as nurse -> 403",
           f"status={r.status_code} body={r.text[:200]}")

    r = requests.post(f"{BASE}/services/{sid}/walk-in", headers=hdr(nurse_tok),
                      json={"name": "WalkinTest", "phone": "+91-90000-00000"}, timeout=30)
    record(r.status_code == 403, "C11. POST /services/{id}/walk-in as nurse -> 403",
           f"status={r.status_code}")

    dummy_appt = "appt_nonexistent"
    r = requests.post(f"{BASE}/services/{sid}/complete/{dummy_appt}", headers=hdr(nurse_tok), timeout=30)
    record(r.status_code == 403, "C12a. POST /services/{id}/complete/{appt} as nurse -> 403",
           f"status={r.status_code}")

    # /appointments/{id}/skip — endpoint does NOT exist in server.py (decorator missing)
    r = requests.post(f"{BASE}/appointments/{dummy_appt}/skip", headers=hdr(nurse_tok), timeout=30)
    record(r.status_code in (403, 404, 405),
           "C12b. POST /appointments/{id}/skip as nurse (endpoint not registered)",
           f"status={r.status_code} (NOTE: skip_appointment in server.py line 989 missing @api_router decorator)")

    # C13 — smoke as doctor -> 200
    # Ensure service running first
    r = requests.post(f"{BASE}/services/{sid}/status", headers=hdr(doctor_tok),
                      json={"status": "running"}, timeout=30)
    record(r.status_code == 200, "C13a. POST /services/{id}/status (doctor, running)",
           f"status={r.status_code}")
    r = requests.post(f"{BASE}/services/{sid}/call-next", headers=hdr(doctor_tok), timeout=30)
    record(r.status_code == 200, "C13b. POST /services/{id}/call-next (doctor)",
           f"status={r.status_code} body={r.text[:120]}")
    r = requests.post(f"{BASE}/services/{sid}/walk-in", headers=hdr(doctor_tok),
                      json={"name": "Smoke Walkin", "phone": "+91-90000-12121"}, timeout=30)
    ok = r.status_code == 200
    walkin_appt_id = r.json().get("appointment_id") if ok else None
    record(ok, "C13c. POST /services/{id}/walk-in (doctor)",
           f"status={r.status_code} appt={walkin_appt_id}")
    if walkin_appt_id:
        r = requests.post(f"{BASE}/services/{sid}/complete/{walkin_appt_id}", headers=hdr(doctor_tok), timeout=30)
        record(r.status_code == 200, "C13d. POST /services/{id}/complete/{appt} (doctor)",
               f"status={r.status_code}")

    r = requests.post(f"{BASE}/services/{sid}/availability", headers=hdr(nurse_tok),
                      json={"name": "hack"}, timeout=30)
    record(r.status_code == 403, "C14. POST /services/{id}/availability as nurse -> 403",
           f"status={r.status_code} body={r.text[:200]}")

    # =============================================================
    # PART D — existing regression
    # =============================================================
    print(f"\n{INFO} === PART D — regression ===")

    from datetime import date as D, timedelta as TD
    target_date = (D.today() + TD(days=3)).isoformat()
    r = requests.get(f"{BASE}/services/{sid}/slots?date={target_date}", timeout=30)
    picked_time = None
    if r.status_code == 200 and r.json().get("available"):
        for s in r.json().get("slots", []):
            if s.get("available"):
                picked_time = s["time"]
                break
    # If no slot on +3d, walk forward up to 14 days
    if not picked_time:
        for offset in range(1, 15):
            d = (D.today() + TD(days=offset)).isoformat()
            r = requests.get(f"{BASE}/services/{sid}/slots?date={d}", timeout=30)
            if r.status_code == 200 and r.json().get("available"):
                for s in r.json().get("slots", []):
                    if s.get("available"):
                        picked_time = s["time"]
                        target_date = d
                        break
                if picked_time:
                    break

    booked_id = None
    ok = False
    detail = f"date={target_date} picked_time={picked_time}"
    if picked_time:
        r = requests.get(f"{BASE}/appointments/active", headers=hdr(customer_tok), timeout=30)
        if r.status_code == 200 and r.json().get("active"):
            old = r.json()["active"]["appointment_id"]
            requests.delete(f"{BASE}/appointments/{old}", headers=hdr(customer_tok),
                            json={"reason": "regression test cleanup"}, timeout=30)
        r = requests.post(f"{BASE}/appointments", headers=hdr(customer_tok),
                          json={"service_id": sid, "scheduled_date": target_date,
                                "scheduled_time": picked_time}, timeout=30)
        if r.status_code == 200:
            ok = True
            booked_id = r.json().get("appointment_id")
            detail += f" booked_id={booked_id}"
        else:
            detail += f" book-status={r.status_code} body={r.text[:200]}"
    record(ok, "D16. Customer can still book an appointment", detail)

    r = requests.get(f"{BASE}/notifications", headers=hdr(customer_tok), timeout=30)
    ok = r.status_code == 200 and "notifications" in r.json() and "unread_count" in r.json()
    record(ok, "D17. GET /notifications (customer)",
           f"status={r.status_code} unread={r.json().get('unread_count') if r.status_code == 200 else '?'}")

    if booked_id:
        try:
            requests.delete(f"{BASE}/appointments/{booked_id}", headers=hdr(customer_tok),
                            json={"reason": "test cleanup"}, timeout=30)
        except Exception:
            pass

    r = requests.get(f"{BASE}/admin/export/customers.csv", headers=hdr(admin_tok), timeout=30)
    ct = r.headers.get("content-type", "")
    first_line = r.text.splitlines()[0] if r.text else ""
    ok = r.status_code == 200 and "text/csv" in ct and first_line.startswith("user_id,name,email")
    record(ok, "D18. GET /admin/export/customers.csv (admin)",
           f"status={r.status_code} ct={ct} header={first_line}")

    # -----------------------------------------------------------------
    total = len(results)
    passed = sum(1 for r in results if r[0])
    print("\n" + "=" * 70)
    print(f"SUMMARY: {passed}/{total} PASSED")
    for ok, label, detail in results:
        if not ok:
            print(f"  {FAIL} {label} :: {detail}")
    print("=" * 70)
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
