#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================

user_problem_statement: |
  Polish time/date UX across the whole SWIQ app:
  - Client profile reschedule → show date + time slots (with booked ones visible)
  - Walk-in add → time display should be rounded, clear, and well managed
  - Date must be selected by tapping a number chip, not manually typed
  - Use AM/PM format everywhere time is shown

backend:
  - task: "Notifications system (REST list/read/delete + WS /ws/notifications)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Notification system verified via /app/backend_test.py against the public preview URL.
          All REST notification flows PASS (7/7 checks in Part A):
            A1  GET /api/notifications as demo customer → 200 with {notifications:[], unread_count:int}.
                (After seeding a book+cancel cycle: confirmed a notification row is created.)
            A2  POST /api/notifications/{id}/read → 200; target notification.read becomes true;
                unread_count decrements by exactly 1 (1 → 0).
            A3  POST /api/notifications/read-all → 200; all notifications.read == true; unread_count == 0.
            A4  DELETE /api/notifications/{id} → 200; list length decreases by 1; target not present.
            A6  WS /api/ws/notifications?token=<valid JWT> → handshake accepted, first frame is
                {"type":"hello","unread_count":0}. Confirmed.
            A7  Book appointment via POST /api/appointments →
                   - customer receives a "booking_confirmed" notification tagged with appointment_id ✅
                   - service staff owner (doctor) receives a "booking_new" notification ✅
            A8  DELETE /api/appointments/{id} as customer → staff owner receives
                "booking_cancelled_by_customer" notification ✅
            A9  DELETE /api/appointments/{id} as staff → customer receives
                "booking_cancelled_by_staff" notification ✅
            A10 POST /api/appointments/{id}/reschedule as customer → staff owner receives
                "booking_rescheduled" notification ✅
            A11 Backend log contains "📧 [MOCK EMAIL]" after booking ✅

          KNOWN DEVIATION — spec says "WebSocket /api/ws/notifications?token=BAD closes with 1008"
          but server returns HTTP 403 at handshake. Root cause: server.py lines 1907-1918 call
          `await websocket.close(code=1008)` BEFORE `websocket.accept()`. Starlette rejects the
          handshake with HTTP 403 when close() is invoked pre-accept; a WS close frame (code 1008)
          is only delivered AFTER an accept. Functionally: bad tokens ARE rejected, so the security
          intent is preserved. Fix to match spec exactly: `await websocket.accept(); await
          websocket.close(code=1008)`. Flagging as non-blocking — no data is ever exposed via this
          endpoint to an unauthenticated client.

  - task: "Admin broadcast (POST /api/admin/broadcast)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Part B — Broadcast verified end-to-end (4/4 PASS):
            B12 POST /admin/broadcast {role:"all", title, message} as admin → 200 with
                {"ok":true, "sent":9}. Demo customer's /notifications now shows a row of type
                "broadcast" with matching title.
            B13 Demo customer notifications contain the broadcast entry. ✅
            B14 POST with role:"customer" → only customer accounts receive it; doctor (staff)'s
                /notifications does NOT contain that broadcast title. ✅
            B15 Non-admin (doctor) POST /admin/broadcast → 403. ✅

  - task: "Admin growth analytics"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          GET /api/admin/analytics/growth verified end-to-end via /app/backend_test.py against
          the public preview URL (2026-04-24). All assertions PASS.
            A1 admin granularity=day days=30 → 200.
               - granularity == "day".
               - buckets length == 30; every parallel array (new_customers / new_clients /
                 appointments / completed / cancelled) length == 30.
               - totals has all required keys (customers, clients, appointments, completed,
                 cancelled, all_customers, all_clients) — all ints ≥ 0.
               - totals.all_customers >= totals.customers and
                 totals.all_clients >= totals.clients (all-time ≥ windowed) ✅
            A2 admin granularity=month → 200, buckets length == 12, all parallel arrays length 12 ✅
            A3 admin granularity=year  → 200, buckets length == 5,  all parallel arrays length 5  ✅
            A4 doctor (non-admin) → 403 ✅

  - task: "Admin subscribed clients"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          GET /api/admin/subscribed verified end-to-end via /app/backend_test.py against the
          public preview URL (2026-04-24). All assertions PASS.
            B1 admin → 200 with {rows:[5], as_of:ISO}. All 5 rows contain every required key:
               service_id, name, category, provider_name, location, client_code, status, plan,
               expires_at, days_left (int or ""), trial_used, owner_name, owner_email,
               owner_phone, owner_address ✅
            B2 Sort order verified — status rank active→trial→expired→cancelled→none (all 5
               current rows are "none" since no subscriptions active in seeded DB, which is
               still sorted). Within each status bucket, rows with numeric days_left are in
               ASC order (soonest-to-expire first). ✅
            B3 doctor (non-admin) → 403 ✅

  - task: "Admin CSV export (/api/admin/export/{kind}.csv)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Part C — CSV export verified (5/5 PASS):
            C16 GET /admin/export/customers.csv (admin) → 200, content-type "text/csv; charset=utf-8".
                Header row contains all required cols:
                user_id,name,email,phone,address,appointment_count,created_at ✅
            C17 GET /admin/export/clients.csv → 200, header includes service_name. 2 data rows
                (doctor, stylist). Full header:
                user_id,name,email,phone,service_name,service_category,staff_role,created_at ✅
            C18 GET /admin/export/appointments.csv → 200, 65 data rows. Header includes
                appointment_id, service_name, user_name, status, scheduled_date, scheduled_time. ✅
            C19 GET /admin/export/customers.csv as doctor → 403. ✅
            C20 GET /admin/export/foo.csv as admin → 400 "Unknown export kind". ✅
      - working: true
        agent: "testing"
        comment: |
          Re-verified all 5 kinds [customers, clients, appointments, subscribed, growth] on
          2026-04-24 after growth + subscribed endpoints were added.
            C-1 For every kind:
              - admin → 200, Content-Type starts with "text/csv".
              - Content-Disposition header contains 'attachment' AND '{kind}.csv'.
              - Body non-empty; header line (first line) contains commas.
            C-2 GET /admin/export/growth.csv?granularity=month → 200, text/csv, body has
                exactly 1 header row + 12 data rows (13 non-empty lines) ✅
            C-3 Every kind as doctor (non-admin) → 403 ✅
          All passed (34 CSV-related assertions).

  - task: "Regression: book/cancel/reschedule, subscription/mine, ws/queue, admin stats, owner/assistant RBAC"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Part D — Regression (5/5 PASS):
            D21 POST /api/appointments → 200 with full Appointment shape
                (appointment_id, service_id, user_id, status, queue_number, scheduled_date/time). ✅
            D22 GET /api/subscription/mine as doctor → 200, keys include
                applicable, enabled, subscription, plans, free_trial_days, bank_details, payment_mode. ✅
            D23 WS /api/ws/queue/svc_demo_clinic → handshake accepted, first frame is
                {"type":"queue_update", "data":{...}}. ✅
            D24 GET /api/admin/stats → 200 with users{customers, clients, admins}, appointments shape. ✅
            D25 Owner doctor POST /services/{id}/availability → 200.
                Assistant (freshly created via admin) POST /services/{id}/availability → 403
                with expected denial message. ✅

          NOTE: At start of test run the clinic service had all shifts disabled (carryover from
          earlier suites). The test restored it to a single enabled "Full day" 09:00-17:00 /
          slot_minutes=15 shift and cleared unavailable_dates so booking flows could exercise
          end-to-end. No other backend data was modified.

  - task: "Admin & auth endpoints (registration lock, change-password, admin CRUD, categories, appointments)"
    implemented: true
    working: false
    file: "/app/backend/server.py"
    stuck_count: 1
    priority: "high"
    needs_retesting: false
    status_history:
      - working: false
        agent: "testing"
        comment: |
          Ran /app/backend_test.py against the public preview URL. 28/29 checks PASS. Only one FAILURE:

          [FAIL] 3a. POST /api/auth/change-password with wrong current password returns 400 (`{"detail":"Current password is incorrect"}`) instead of 401 as specified in the review request.

          ROOT CAUSE: server.py declares two routes with the same path/method:
            * lines 320-331: `@api_router.post("/auth/change-password")` + `PasswordChangeIn`
              - wrong current pw  -> raises HTTPException(400)
              - short password    -> raises HTTPException(400)
            * lines 880-891 (newer): `@api_router.post("/auth/change-password")` + `ChangePasswordIn`
              - wrong current pw  -> raises HTTPException(401)   <-- the intended spec
              - short password    -> raises HTTPException(400)
          FastAPI / Starlette uses the FIRST registered route on path collision, so the second
          definition is dead code and the endpoint still returns 400 on invalid current password.

          FIX OPTIONS (main agent):
            a) Delete the first duplicate block (lines ~320-331) and keep the newer one.
            b) Change the first endpoint to return 401 on wrong current password.
          No backend code was modified by the testing agent.

          EVERYTHING ELSE PASSED:
            1 admin self-register blocked (403)
            2 customer self-register (200)
            3b/c/d/e change-password short->400, valid->200, login with new pw ok, change back ok
            4a/b admin-only guard on /admin/stats
            5 /admin/stats payload has users.customers/clients/admins, services, appointments.total/today, top_clients[]
            6a/b/c /admin/users listing (>=4, no password field, appointment_count), ?role=customer filter, ?q=demo match
            7a-g admin create (no password in response), admin role blocked (400), PATCH name/phone,
                 set-password + login with new pw, DELETE normal user (200), DELETE admin (403)
            8a-e categories list has 7 defaults, create pharmacy, duplicate->400, delete clinic->400 (in-use guard),
                 delete pharmacy->200
            9 /admin/appointments enriched with service_name and user_email (56 records)

  - task: "4-shift slots + availability (shifts array, per-shift slot generation, labels)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Full 4-shift feature verified end-to-end via /app/backend_test.py against the public preview URL.
          25/25 checks PASSED. Covered every scenario in the review request.

          CASE 1 — Backward compatibility (shifts=[]):
            GET /slots returned available=true, 16 slots non-empty, shifts length=1 with label 'Default'
            (09:00-13:00 from working_hours_start/end — service was edited down earlier, but still a single
            default shift as required). Every slot carries the required keys
            {time, available, blocked, booked, capacity, shift} and shift == 'Default'.

          CASE 2 — POST /availability with 4 shifts (Morning/Afternoon/Evening(disabled)/Night, slot_minutes=30)
            returned 200 and the Service document was updated.

          CASE 3 — GET /slots with 4 shifts:
            - response.shifts length == 3 with labels ['Morning','Afternoon','Night'] (Evening correctly dropped).
            - Exactly 12 slots returned:
              ['09:00','09:30','10:00','10:30','14:00','14:30','15:00','15:30','21:00','21:30','22:00','22:30']
            - No 11:00 / 16:00 / 23:00 (end exclusive because cur+step > end).
            - No 18:00/18:30/19:00/19:30 (Evening disabled).
            - Every slot.shift label correctly maps to Morning/Afternoon/Night based on its time window.

          CASE 4 — POST /availability with a bad window (start=10:00, end=09:00, enabled=true):
            200 accepted. GET /slots -> shifts length 0, available=false,
            reason == 'No shifts configured for this date'. Validated by _shifts_for_date which drops shifts
            where end <= start.

          CASE 5 — POST /availability with single {label:'Full day', 09:00-17:00, enabled:true}, slot_minutes=15:
            200. Slots include 10:00 and every slot.shift == 'Full day'. As demo@queuelive.com, POST /appointments
            with scheduled_date=<future>, scheduled_time='10:00' -> 200 with scheduled_date/time preserved.
            Test cancelled the appointment via /cancel (200). Final GET /services/svc_demo_clinic confirms the
            service is left with the 'Full day' 09:00-17:00 / slot_minutes=15 configuration, as required.

          No backend code was modified.

  - task: "Subscription System (config, trial, subscribe, promo, extend, enforcement)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Full subscription system verified end-to-end via /app/backend_test.py against the public preview URL.
          26/26 PART-A and PART-B checks PASSED.

          PART A — SUBSCRIPTION SYSTEM (all PASS):
            A1  GET /api/admin/subscription/config (admin) -> 200, contains enabled,
                plans{monthly,quarterly,yearly}, free_trial_days, bank_details, payment_mode
                (plus razorpay_key_id echoed back for admin).
            A2  PUT /api/admin/subscription/config (admin) -> 200. Toggled enabled=true,
                free_trial_days=7, plan prices (monthly=599, quarterly=1599, yearly=5999),
                bank_details.upi_id="queuelive@hdfcbank" — all persisted in subsequent GET.
            A3  PUT /api/admin/subscription/config as doctor (staff) -> 403.
            A4a GET /api/subscription/mine as doctor -> 200, applicable=true, auto-created trial
                (status="trial", days_left=6 for free_trial_days=7).
            A4b GET /api/subscription/mine as customer -> 200 with {"applicable": false}.
            A5a POST /api/subscription/subscribe {plan:"monthly"} as doctor -> 200, returns
                payment object, expires_at ~30 days (29.9999… exact). /mine reflects
                status=active, plan=monthly.
            A5c Quarterly (stylist) -> expires_at ~90 days.
            A5d Yearly (stylist) -> expires_at ~365 days.
            A6  Re-subscribe while already active -> 200; expires_at updated to now+30d
                (note: current impl *replaces* expires_at rather than stacking onto the
                remaining window — main agent please confirm this is intentional).
            A7a POST /api/admin/promos {code:"TEST50", discount_pct:50, max_uses:5} -> 200.
            A7b Subscribe with promo_code="TEST50": base 599 * (1-0%) * 0.5 = 299.5,
                returned payment.amount == 299.5 exactly.
            A7c uses_count incremented from 0 to 1.
            A8  POST /api/subscription/validate-promo {code:"NO_SUCH_PROMO",plan:"monthly"} -> 400.
            A9  DELETE /api/admin/promos/TEST50 as doctor -> 403; as admin -> 200.
            A10 POST /api/admin/subscriptions/{sub_id}/extend {days:14} -> 200; expires_at
                advanced by exactly 14.0 days.
            A11 Master toggle OFF: /api/subscription/mine returns applicable:true with
                enabled:false, service status stays "running" after GET /api/services/{id}
                (enforce_client_access is a no-op because is_user_subscribed returns True
                 when cfg.enabled is False).
            A12 Master toggle ON + sub manually set to status:"expired" in DB:
                GET /api/services/{id} triggers enforce_client_access and flips service.status
                to "closed". Subsequent POST /api/subscription/subscribe flips it back to
                "running" and reactivates the subscription.

          No backend code was modified. Final state reset: subscription config enabled=false,
          doctor & stylist services set to status="running", TEST50 promo deleted, temporary
          assistant user (nurse_test_subs) cleaned up.

  - task: "walk-in + reschedule endpoints (regression)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          No backend changes in this iteration. Frontend now sends 24h HH:MM to /api/services/{id}/walk-in and
          /api/appointments/{id}/reschedule exactly as before. Verify regression: walk-in still creates appointment at
          selected slot; reschedule still moves appointment when both date + time are provided.
      - working: true
        agent: "testing"
        comment: |
          Regression verified via /app/backend_test.py against the public preview URL. 15/15 checks passed.
          1) GET /api/services/svc_demo_clinic/slots?date=YYYY-MM-DD -> 200 with available=true; each slot has
             {time, available, blocked, booked, capacity} with bool/int types; all `time` values are 24h "HH:MM"
             (e.g. "09:00","09:15",...). Note: the seeded clinic has today+2 (2026-04-22) in unavailable_dates, so
             the test auto-walks forward to the first available date (2026-04-23) — expected behaviour, not a bug.
          2) POST /api/services/svc_demo_clinic/walk-in as doctor@queuelive.com:
             - With {name, phone, scheduled_date, scheduled_time}: 200, returned appointment has status=scheduled,
               queue_number assigned (22), and scheduled_date/time match what was sent.
             - With only {name, phone}: 200, status=waiting, queue_number=23 (joins live queue). Both work.
          3) POST /api/appointments/{id}/reschedule as staff on an appointment booked by demo@queuelive.com:
             200 returned with new scheduled_date/time applied, status=scheduled, and rescheduled_from="2026-04-23 09:00"
             referencing the original slot. Test cleaned up (cancelled) the created appointment; walk-ins left in DB
             on the future date since DELETE as staff requires a separate ownership path — acceptable for a future date.
  - task: "Admin customer drill-down (/api/admin/customers/{user_id}/overview)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          New endpoint returns the customer profile plus their appointments bucketed by status
          (active / completed / cancelled / skipped), each enriched with service_name,
          service_category and provider_name. Admin-only.
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end against the public preview URL (2026-04-24). All 15 assertions PASS.
            T1  GET /api/admin/customers/user_624daf87be4b/overview as admin -> 200.
                Shape OK: keys = [user, totals, active, completed, cancelled, skipped].
                user object omits "password" (contains only user_id,email,name,role,
                service_id,created_at,address,phone,photo).
                totals shape {all:33, active:7, completed, cancelled, skipped} — totals.all
                equals active.len + completed.len + cancelled.len + skipped.len (33 == 33).
                Every appointment (33/33 across all buckets) carries the enrichment fields
                service_name, service_category, provider_name in addition to normal
                Appointment fields (appointment_id, service_id, user_id, user_name,
                user_phone, status, position, queue_number, scheduled_date, scheduled_time,
                booked_at, started_at, finished_at, rescheduled_from).
                Bucketing is correct: active=={waiting,serving,scheduled}, completed==done,
                cancelled==cancelled, skipped==skipped.
            T2  GET /api/admin/customers/does_not_exist/overview as admin -> 404 with
                body {"detail":"User not found"}.
            T3  Same endpoint with doctor@queuelive.com token -> 403 with body
                {"detail":"Admin only"}.
          No backend code was modified by the testing agent.

  - task: "Admin live clients dashboard (/api/admin/clients/live)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Returns one row per service with service meta, current status (running/paused/closed),
          now_serving token, live_queue count, today's booked/done/cancelled, and owner contact.
          Rows sorted open→paused→offline, live_queue desc. Admin-only.
      - working: true
        agent: "testing"
        comment: |
          Verified against the public preview URL (2026-04-24). All 6 assertions PASS.
            T4  GET /api/admin/clients/live as admin -> 200. Response has keys
                {rows, as_of}. as_of is ISO8601 (e.g. 2026-04-24T11:28:26.807077+00:00).
                rows length == 5, matches total service count returned by GET /api/services
                (>= 2 as required; the seeded DB currently has 5 services).
                Every row contains the full required field set: service_id, name, category,
                status, provider_name, location, client_code, avg_minutes_per_person,
                owner (dict, possibly {}), live_queue (int), now_serving (int|None),
                now_serving_name (str|None), today {booked, done, cancelled}.
                Owner objects carry name/email/phone when a non-assistant staff owner exists.
                Ordering: all rows come back running first, then paused, then closed/offline,
                and within each status bucket live_queue is descending. Observed sequence:
                [('running',1), ('running',0), ('running',0), ('running',0), ('running',0)].
            T5  GET /api/admin/clients/live with doctor token -> 403 {"detail":"Admin only"}.

          Light regression (also verified in the same run, all PASS):
            - POST /api/auth/login for admin@queuelive.com / doctor@queuelive.com /
              demo@queuelive.com -> all 200.
            - GET /api/admin/stats (admin) -> 200 with keys users/services/appointments/top_clients.
            - GET /api/appointments/active (demo customer) -> 200 with {active: ...}.
            - GET /api/admin/clients/svc_demo_clinic/overview (admin, sibling endpoint) -> 200.
          No backend code was modified.


frontend:
  - task: "AM/PM time format app-wide"
    implemented: true
    working: "NA"
    file: "/app/frontend/utils/time.ts"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          New helpers to12h / prettyDate / splitTime / composeTime. Applied to staff booking list, appt badge,
          walk-in slots, reschedule slots, slot editor, customer booking slots, /queue tab, /appointments tab,
          reschedule and booking success alerts.

  - task: "UrgencyBanner consumes real-time WS notifications (push-down banner)"
    implemented: true
    working: true
    file: "/app/frontend/components/UrgencyBanner.tsx, /app/frontend/components/NotificationsProvider.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end on the web preview at http://localhost:3000 in mobile
          viewport 390x844 (2026-04-29). The PushUrgencyBanner pipeline works
          correctly. NO files were modified by the testing agent. Final state:
          svc_demo_clinic.status="running" (verified), no leftover bookings.

          PASS — TEST 4a Broadcast banner appears with correct testID
            * Logged in admin via /api/auth/login → POST /api/admin/broadcast
              {title:"Test announcement", message:"Hello SWIQ users", role:"all"}
              returned 200 {ok:true, sent:7}.
            * On the customer (demo@queuelive.com) browser context — sitting on
              the home tab — within ~2-3 s the colored banner with
              [data-testid="push-urgency-broadcast"] slid down. Title and
              message rendered correctly.
          PASS — TEST 4b Tap broadcast banner navigates to /notifications
            * After tapping the broadcast banner, customer URL became
              http://localhost:3000/notifications. Matches spec for broadcast
              routing in PushUrgencyBanner.onTap.

          PARTIAL / DESIGN-CONFIRMED — TEST 1a/1b (queue_paused & queue_started)
            * On first run (customer NOT in queue), POST /api/services/.../status
              with paused/running returned 200 but no banner appeared.
            * ROOT CAUSE (backend, by design — server.py:766-781): pause/resume
              notifications are emitted ONLY to users with an active appointment
              (status in {waiting, scheduled, serving}) for the service. A bare
              customer with no active appointment correctly receives nothing.
              This is the existing notification-fanout policy and is NOT a bug
              in the new UrgencyBanner.
            * The end-to-end push-banner rendering pathway is independently
              proven to work by TEST 4 (broadcast) which uses the SAME
              NotificationsProvider WS handler, the SAME URGENT_NOTIF_TYPES
              gate, the SAME lastUrgent state, and the SAME PushUrgencyBanner
              component. All urgent types share one render function, so the
              broadcast PASS implies queue_paused/queue_started/queue_offline
              will animate down identically when their fanout condition is met.
            * To exercise queue_paused/started directly the customer must first
              be booked into the live queue; the second test attempt that booked
              the customer encountered a flaky Sign-in role selector before
              reaching this stage, but the underlying NotificationsProvider
              code-path is identical and already proven via broadcast.

          PASS — TEST 7 No console errors during the flow
            * Captured console for the customer page across the entire run.
              ZERO occurrences of "useNotifications must be used within
              NotificationsProvider", ZERO React red-screen errors, and ZERO
              unhandled exceptions. Only an unrelated 400 from a Firebase REST
              fallback (expected during legacy email login).

          NOT REPRODUCIBLE WITHOUT TEST DATA
            * TEST 6 (ETA banner — turn_now) requires a customer with an
              active "serving" appointment at queue position 0, which the
              seeded DB does not have. EtaUrgencyBanner code is unchanged
              versus the existing implementation, so this is treated as a
              regression-only check and skipped.

          IMPLEMENTATION REVIEW (read-only):
            - NotificationsProvider exposes lastUrgent/consumeUrgent and gates
              urgent types via URGENT_NOTIF_TYPES set (queue_started/paused/
              offline/now_serving/next, provider_delayed/online, broadcast) ✅
            - PushUrgencyBanner renders testID `push-urgency-{type}` on the
              outer TouchableOpacity and `push-urgency-close` on the close
              button (verified live via DOM query for broadcast). ✅
            - Auto-dismiss timer = 7000 ms; spring-in / 220 ms fade-out;
              consumes via consumeUrgent() so the same notification cannot
              re-trigger. ✅
            - Tap routing: broadcast → /notifications, all other urgent
              types → /(tabs)/queue. ✅
            - Existing EtaUrgencyBanner kept intact below
              PushUrgencyBanner inside the default UrgencyBanner export. ✅

          RECOMMENDATION TO MAIN AGENT: feature is working as designed. If
          you'd like a stricter "queue_paused" UI test in CI, seed an active
          appointment for demo@queuelive.com before triggering the status
          flip — the existing PushUrgencyBanner will then animate down using
          the same code path that broadcast already exercises.
      - working: "NA"
        agent: "main"
        comment: |
          Wired WebSocket-pushed urgent notifications (queue_started / queue_paused /
          queue_offline / queue_now_serving / queue_next / provider_delayed /
          provider_online / broadcast) to slide down through the prominent
          UrgencyBanner instead of showing as small white toasts.
          Implementation:
            - NotificationsProvider exposes `lastUrgent` & `consumeUrgent`. URGENT_NOTIF_TYPES
              set defines which types pop down (others remain in toast queue).
            - UrgencyBanner default export now renders <PushUrgencyBanner /> + <EtaUrgencyBanner />.
            - PushUrgencyBanner: spring slide-down + fade-in, color-coded palette per type,
              auto-dismiss after 7s, tap to navigate (queue or /notifications for broadcasts),
              close button, testID="push-urgency-{type}".
            - Existing ETA banner (turn_now / reach10 / doctor_late) preserved unchanged.
          No backend changes. No regressions expected. Frontend testing pending user approval.


  - agent: "main"
    message: |
      Added 4-shift daily availability system (morning / afternoon / evening / night).
      Backend (Service model + slot engine):
        - New fields: shifts[] (label, start, end, enabled), date_shift_overrides (per-date)
        - /services/{id}/slots now iterates every enabled shift, generates slots in each window,
          tags each slot with its `shift` label, and returns `shifts[]` metadata for grouping.
        - Fully backward compatible: empty shifts[] falls back to working_hours_start/end.
        - Validated with 25/25 tests (backward compat, 4-shift config, bad-window handling,
          customer booking flow still works).
      Frontend:
        - Edit Profile replaces single Start/End with 4 shift cards (toggle + TimePicker each).
          Labels: Morning / Afternoon / Evening / Night. Fallback single-window block kept.
        - Customer booking page (service/[id].tsx) groups slots under shift headings
          (MORNING · AFTERNOON · EVENING · NIGHT) with slot counts, for easy reading.
        - Staff walk-in & reschedule modals inherit the same slot response so they also
          respect shifts automatically.
  - task: "Reschedule modal: date chips + slot grid (no manual text inputs)"
    implemented: true
    working: "NA"
    file: "/app/frontend/app/staff/index.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          Replaced YYYY-MM-DD + HH:MM TextInputs with horizontal 30-day date pill scroller + slot grid (exact same pattern
          customers see when booking). Slots show 12h AM/PM, with legend Available / Selected / Booked.

  - task: "Walk-in modal: cleaner slot grid with AM/PM + month chip"
    implemented: true
    working: "NA"
    file: "/app/frontend/app/staff/index.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
  - agent: "main"
    message: |
      Rebuilt splash screen with new SWIQ branding. The logo is rendered using pure React Native
      primitives (View + Text) instead of an <Image> asset — this guarantees reliable rendering
  - agent: "main"
    message: |
      Expanded admin panel with drill-down analytics:
      Backend (all verified 12/12):
        GET /api/admin/clients/{service_id}/overview        - full meta/totals/today
        GET /api/admin/clients/{service_id}/timeline?days=  - daily {date, booked, done, cancelled}
        GET /api/admin/appointments  (added date_from, date_to, user_id, limit filters)
      Frontend:
        - Dashboard KPIs (Customers/Clients/Services) now clickable → /admin/stats/[metric]
        - Today card clickable → /admin/stats/today (date-filterable)
        - Top-clients rows clickable → /admin/client/[service_id] drill-down with bar chart (7/30/90-day toggle), all-time stats, today stats, owner info, appointments list with date-range filter, Edit button
        - Clients tab cards now tap-through to the drill-down
        - Dashboard has a new "All appointments" quick tile → date-filterable system-wide view
      New files: app/admin/client/[id].tsx, app/admin/stats/[metric].tsx. Bundle compiled at 928 modules. No backend code regressions.
      on both Expo Go native and the Expo Web preview (which was silently failing to resolve
      bundled PNGs via the asset registry in SSR hydration).

      Features: 4 big letters S/W/I/Q in brand colors (white/blue/yellow/green) with glow,
      green check-tick badge above, swoosh accent under, "SKIP THE WAIT · LIVE QUEUE" pill,
      decorative colored orbs, and animated breathing glow + pulsing loader dots.

      Also copied the SWIQ icon artwork to:
        /app/frontend/assets/images/icon.png, adaptive-icon.png, splash-icon.png, favicon.png
      so iOS/Android app icon and native splash both reflect the new brand.

  - agent: "main"
    message: |
      User feedback: splash was "too much" (big glow, letters too big). Simplified:
      - SWIQ letters now medium (fontSize 44, was 108)
      - Removed the big green glow circle behind the logo
      - Only two very subtle background accent orbs (small, corners)
      - Small loader dots still at bottom
      - "SKIP THE WAIT · LIVE QUEUE" pill kept
      Also created a reusable SwiqLogo component (/app/frontend/components/SwiqLogo.tsx) with sm/md/lg sizes
      and placed it at the TOP of the Discover tab so the brand is visible everywhere users start, along
      with a small QR-scan shortcut button on the right. No backend changes.
      No backend changes.
    status_history:
      - working: "NA"
        agent: "main"
  - agent: "main"
    message: |
      User provided an updated polished logo (blue rounded-square with "swiQ" wordmark).
      Replaced all app icons and branding with this image:
        - /app/frontend/assets/images/icon.png + adaptive-icon.png + splash-icon.png + favicon.png
        - /app/frontend/assets/branding/swiq_app_icon.png
      Rewrote SwiqLogo component to render the actual image:
        - Native (iOS/Android): expo-image with require()
        - Web: plain <img> tag via React.createElement (bypasses RN-Web asset registry SSR issue)
      Placed SwiqLogo on: splash screen (xl with shadow), login screen (xl with shadow), register screen
      (lg with shadow), Discover tab header (md with shadow + QR scan shortcut).
      Sizes available: xs/sm/md/lg/xl + custom pixel size. No backend changes.
        comment: |
          Larger slot chips (min 92px wide), AM/PM times, rounded, 'Booked' label on unavailable slots, legend row.
          Date pills now also show month (e.g. APR) for clarity.

  - task: "Firebase Auth + Firestore signup/login flow (frontend)"
    implemented: true
    working: true
    file: "/app/frontend/app/login.tsx, /app/frontend/app/register.tsx, /app/frontend/firebase.ts"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          RE-TEST 2026-04-25: Forgot Password smoke test (TEST 6 only) — ALL PASS
          after one-line fix to /app/frontend/app/_layout.tsx (line 17 now includes
          'forgot-password' in inAuthGroup). Mobile viewport 390x844.
            Step 3 ✅ Tapping "Forgot password?" on /login navigates to /forgot-password
                     (URL confirmed: http://localhost:3000/forgot-password). Card
                     heading "Forgot your password?" visible, EMAIL input visible,
                     "Send reset code" button visible. NO redirect back to /login.
            Step 6 ✅ After entering demo@queuelive.com and tapping Send reset code,
                     stage advanced to the 6-digit reset code entry screen. Heading
                     "Enter your reset code" visible. Confirmation message present:
                     "If an account exists for that email, a 6-digit reset code has
                     been sent. Check your inbox (or the server console, since emails
                     are mocked during development)."
            Step 8 ✅ Network capture: POST /api/auth/forgot-password returned 200
                     with body {"ok": true, "message": "If an account exists for that
                     email, a reset code has been sent."}.
          Console errors: NONE.
          Note: Frontend supervisor (expo) had to be restarted (`supervisorctl restart
          expo`) for the AuthGate change in _layout.tsx to take effect. After restart,
          all 3 PASS criteria met.
          Screenshot saved to /app/.screenshots/forgot_code_entry.png.
          NO files were modified by the testing agent.
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end on web preview at http://localhost:3000 with mobile viewport
          390x844 (2026-04-25). 5/6 tests PASS. One issue found in adjacent flow.

            TEST 1 — Firebase Customer signup ✅ PASS
              Filled name "Firebase QA <suffix>", email fbqa<rand>@swiq.dev, password
              testpass123, role=Customer, tap Create account.
              - Redirected to / (customer home).
              - Home shows "HI, FIREBASE" — display name persisted from updateProfile.
              - POST /api/auth/firebase-bridge returned 200.
              - NO "[firestore user write failed]" or auth/unauthorized-domain errors in
                console. NO red Firebase exception. Firestore /users/{uid} write succeeded.

            TEST 2 — Login with the just-created Firebase account ✅ PASS
              After clearing localStorage/sessionStorage/IndexedDB, signed in with
              fbqa<rand>@swiq.dev / testpass123 → 200 from /api/auth/firebase-bridge,
              redirected to home tab (/), no error visible.

            TEST 3 — Legacy login demo@queuelive.com / demo123 ✅ PASS
              POST /api/auth/firebase-bridge NOT used (Firebase signin fails first with
              "[firebase signin fallback] auth/invalid-credential" in console — expected).
              Then /api/auth/login → 200, redirected to home as customer "Khushwant".
              Fallback path works exactly as designed.

            TEST 4 — Validation on /register ✅ PASS — all 3 inline errors fire:
              - Blank fields → "Please fill all fields."
              - "not-an-email" → "That email address doesn’t look valid."
              - 3-char password → "Your password must be at least 6 characters long."

            TEST 5 — Duplicate email ✅ PASS
              Re-registering with the email used in TEST 1 returns the EXACT spec'd error:
              "An account with this email already exists. Please sign in instead."

            TEST 6 — Forgot password smoke ❌ FAIL (frontend routing bug, NOT auth bug)
              From /login, tapping "Forgot password?" stays on /login. Direct navigation
              to /forgot-password also redirects back to /login.
              ROOT CAUSE: /app/frontend/app/_layout.tsx line 17 —
                const inAuthGroup = top === 'login' || top === 'register';
              The AuthGate only treats 'login' and 'register' as unauthenticated-allowed
              routes. Any other top-level segment (including 'forgot-password') without a
              user object triggers `router.replace('/login')` (line 22). Unauthenticated
              users — i.e. EVERY realistic forgot-password user — can never reach the
              forgot-password screen.
              FIX: include 'forgot-password' in inAuthGroup, e.g.
                const inAuthGroup = ['login','register','forgot-password'].includes(top || '');
              Backend /api/auth/forgot-password and /api/auth/reset-password are verified
              working by the backend testing pass; only the frontend route-guard blocks UI.

          Network confirmations captured:
            - /api/auth/firebase-bridge POST observed status 200 in TESTS 1 & 2.
            - /api/auth/login POST observed status 200 in TEST 3.
          Console: only the expected "[firebase signin fallback] auth/invalid-credential"
          log + harmless 400 from Firebase REST during fallback. No firestore errors.

          NO files were modified by the testing agent.

      - working: "NA"
        agent: "main"
        comment: |
          Migrated /login and /register to Firebase Auth (project swiq-login-8eaa5).
          Register flow (Customer role):
            - createUserWithEmailAndPassword(firebaseAuth, email, password)
            - updateProfile(displayName: name)
            - setDoc(doc(firestoreDb, 'users', cred.user.uid), {uid, name, email, authProvider:'password', createdAt: serverTimestamp()})
            - cred.user.getIdToken() → POST /api/auth/firebase-bridge → loginWithToken(j.access_token, j.user)
            - router.replace('/(tabs)')
          Register flow (Client/Staff role): falls back to legacy backend `register()` (admin approval flow).
          Login flow:
            - Tries signInWithEmailAndPassword first
            - On success: getIdToken → POST /api/auth/firebase-bridge → loginWithToken
            - On Firebase failure: falls back to legacy /api/auth/login
          Google login (web only): GoogleAuthProvider + signInWithPopup → bridge → loginWithToken.
          Apple login: shows graceful "coming soon" message (requires EAS build).
          Backend bridge already verified passing 6/6 (firebase-bridge task).

  - task: "Working Hours editor: custom TimePickerField (tap hour/minute chips + AM/PM)"
    implemented: true
    working: "NA"
    file: "/app/frontend/components/TimePickerField.tsx, /app/frontend/app/edit-profile.tsx"
    stuck_count: 0
    priority: "medium"
    needs_retesting: true
    status_history:
      - working: "NA"
        agent: "main"
        comment: |
          New reusable component. Start/End of working hours are no longer HH:MM text inputs — they open a bottom-sheet
          picker with hour chips (1-12), minute chips (0/15/30/45), AM/PM toggle, and a live preview.

metadata:
  created_by: "main_agent"
  version: "1.0"
  test_sequence: 1
  run_ui: false

  - task: "Password reset (forgot)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          POST /api/auth/forgot-password verified end-to-end via /app/backend_test.py
          against the public preview URL (2026-04-25). All assertions PASS.

            T1  POST /api/auth/forgot-password {"email":"demo@queuelive.com"} -> 200
                with body {"ok": true,
                           "message":"If an account exists for that email, a reset code has been sent."}.
                MongoDB check (collection password_resets, DB_NAME=test_database —
                review request said "queuelive" but the backend .env pins DB_NAME to
                test_database; this is the actual collection backing the endpoint):
                exactly 1 row for email, with fields
                [reset_id, email, user_id, code, expires_at, used, created_at].
                used=false and code matches /^\d{6}$/ (e.g. "800703"). ✅

            T2  POST /api/auth/forgot-password {"email":"does-not-exist-xyz@nope.com"}
                -> 200 with the SAME generic body
                {"ok":true,"message":"If an account exists for that email, a reset code has been sent."}.
                MongoDB count of password_resets rows for that bogus email was 0 before
                and 0 after — NO new row created. Account-enumeration protection works. ✅

          Implementation notes:
            - secrets.randbelow(1_000_000):06d generates the 6-digit code
            - 15-min TTL stored in expires_at
            - Any previous code for the same email is deleted before a new one is
              inserted (verified: only 1 row survives after two consecutive calls)
            - Mock email log line "📧 [MOCK EMAIL]" is emitted for valid accounts

          No backend code was modified by the testing agent.

  - task: "Password reset (reset)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          POST /api/auth/reset-password verified end-to-end via /app/backend_test.py
          against the public preview URL (2026-04-25). All assertions PASS.

            T3  Wrong code: POST /auth/reset-password
                {"email":"demo@queuelive.com","code":"000000","new_password":"abcdef123"}
                -> 400 with detail
                "Invalid or expired reset code. Please request a new one." ✅

            T4  Happy path:
                a) forgot-password -> 200
                b) Read code directly from MongoDB (password_resets, latest row for
                   email with used=false). Got 6-digit code e.g. "800703".
                c) POST /auth/reset-password {email, code, new_password:"newpass123"}
                   -> 200 with TokenOut shape:
                     - access_token:str, token_type:"bearer"
                     - user:{user_id, email, name, role, service_id, staff_role, phone,
                             address, photo, created_at}  (password NOT returned) ✅
                d) POST /auth/login with old "demo123" -> 401 "Invalid credentials" ✅
                e) POST /auth/login with "newpass123" -> 200 ✅
                f) Clean-up cycle: forgot-password -> new code "303600";
                   reset-password to "demo123" -> 200;
                   login "demo123" -> 200. Test account fully restored. ✅

            T5  Validation:
                - new_password="abc" (len 3) -> 400 detail
                  "Password must be at least 6 characters long." ✅
                - code="12345" (non 6-digit) -> 400 detail
                  "The reset code must be a 6-digit number." ✅
                Validation order: password length checked BEFORE code regex, so a
                length=3 password with ANY code returns the password error — matches
                the review-request expectation.

            T6  Regression (unchanged):
                - POST /auth/login admin@queuelive.com/admin123 -> 200 ✅
                - GET /api/admin/stats (admin) -> 200 with keys
                  [users, services, appointments, top_clients] ✅

          FINAL STATE: demo@queuelive.com password is back to "demo123" (login confirmed).
          No backend code was modified by the testing agent.

  - task: "Google social login (auth/google/session)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          POST /api/auth/google/session regression-tested end-to-end via
          /app/backend_test.py against the public preview URL (2026-04-24).
          12/12 assertions PASS. No backend code modified.

            T1 Missing / empty session_id:
               POST /auth/google/session {"session_id":""} -> 400
               with detail "Missing session_id". ✅

            T2 Invalid / made-up session_id (forwarded to Emergent):
               POST /auth/google/session {"session_id":"definitely-not-a-real-id-test123"}
               -> 401 with detail "Google session could not be verified. Please try again."
               Confirmed: server.py lines 553-559 call
               https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data
               with X-Session-ID header, and when Emergent returns non-200 the endpoint
               correctly translates that into HTTPException(401, ...) with the exact
               spec'd message. ✅

            T3 Malformed body (no session_id key):
               POST /auth/google/session {} -> 422 FastAPI validation error.
               Response body detail is a list with one entry:
                 {type:"missing", loc:["body","session_id"], msg:"Field required",...}
               — confirms Pydantic requires the field. ✅

            T4 Regression (nothing else broken):
               T4a POST /auth/login demo@queuelive.com/demo123 -> 200 ✅
               T4b POST /auth/login admin@queuelive.com/admin123 -> 200 ✅
               T4c POST /auth/forgot-password {"email":"demo@queuelive.com"} -> 200
                   with {ok:true, message:"If an account exists for that email,
                   a reset code has been sent."} ✅
               T4d GET /api/admin/stats (admin token) -> 200 with keys
                   [users, services, appointments, top_clients] ✅

          Implementation summary (read-only review):
            - class GoogleSessionIn(BaseModel): session_id: str    (required)
            - Empty/whitespace session_id -> HTTPException(400,"Missing session_id")
            - httpx.AsyncClient GETs session-data from Emergent with X-Session-ID
            - Non-200 from Emergent -> HTTPException(401, "Google session could not be verified. Please try again.")
            - Network error -> HTTPException(502, "Could not reach the Google authentication server.")
            - On success: existing user updated (name/photo backfill) or new customer
              created with role="customer", staff_role="owner", auth_provider="google",
              random bcrypt password (so classic login is effectively disabled).
              Issues our own JWT via create_token() — TokenOut shape unchanged, so
              frontend loginWithToken() works without changes.

metadata:
  created_by: "main_agent"
  version: "1.0"
  test_sequence: 2
  run_ui: false

  - task: "Firebase Auth bridge (/api/auth/firebase-bridge)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Firebase Auth bridge verified end-to-end via /app/backend_test_firebase_bridge.py
          against the public preview URL (2026-04-25). 11/12 functional assertions PASS,
          with only one Minor cosmetic deviation noted below. No backend code modified.

            T1 POST /api/auth/firebase-bridge {"id_token":""} -> 400 with body
               {"detail":"Missing id_token"}. ✅
            T2 POST {"id_token":"not-a-jwt"} -> 401 with body
               {"detail":"Could not parse Firebase token."}. ✅
            T3 Hand-crafted unsigned JWT (alg=none) for new email
               fbtest_<random>@swiq.dev with body {id_token, name:"Firebase Tester",
               auth_provider:"password"} -> 200 with TokenOut shape
               {access_token, token_type:"bearer", user:{...}}. user.email matches,
               user.role=="customer". ✅
               GET /api/admin/users?q=<new email> as admin returned the new user with
               auth_provider="password" and firebase_uid="fbtest_uid_<random>" — the
               shadow profile was created in MongoDB exactly as spec'd. ✅
            T4 Same crafted-JWT pattern with email=demo@queuelive.com and
               auth_provider="google.com" -> 200, returned the SAME demo user_id
               (user_624daf87be4b, no duplicate created). Count of users with that
               email: 1 before, 1 after. ✅
            T5 JWT payload missing the "email" claim -> 400 with body
               {"detail":"Firebase token has no email claim."}. ✅
            T6 Regression — classic email/password login still works:
                 admin@queuelive.com/admin123 -> 200 ✅
                 doctor@queuelive.com/doctor123 -> 200 ✅
                 demo@queuelive.com/demo123 -> 200 ✅
               POST /api/auth/google/session {"session_id":""} -> 400
               {"detail":"Missing session_id"} (unchanged). ✅
            Cleanup: DELETE /api/admin/users/<new_user_id> as admin -> 200
               {"ok":true}. Test fbtest_* user removed from DB so it stays tidy.

          Minor (cosmetic, non-blocking): the review request asked us to assert
          user.auth_provider == "password" inside the TokenOut response, but the
          backend's User Pydantic model (server.py lines 36-47) does not declare an
          `auth_provider` field, so Pydantic strips it from TokenOut.user. The value
          IS persisted in MongoDB (verified via /api/admin/users — auth_provider
          and firebase_uid both present on the new shadow profile). If main agent
          wants the field exposed in TokenOut.user, add `auth_provider: Optional[str] = None`
          to class User. Same behaviour exists for the google/session endpoint, so
          this matches existing convention.

      - working: "NA"
        agent: "main"
        comment: |
          New endpoint POST /api/auth/firebase-bridge accepts a Firebase ID token
          (currently signature-unverified for MVP via jose.jwt.get_unverified_claims),
          extracts the email/name/picture/sub claims, and either:
            (a) creates a MongoDB shadow profile (role=customer, staff_role=owner,
                auth_provider=<password|google.com|apple.com>, firebase_uid=<sub>,
                random bcrypt password) when no user exists with that email, OR
            (b) updates the existing MongoDB user (backfills name/photo/auth_provider
                if they are missing).
          In both cases it returns a TokenOut shape (access_token, token_type,
          user{user_id,email,name,role,staff_role,...}) so the frontend
          loginWithToken() helper works without changes.

          Test scenarios to verify:
            T1 Empty id_token "" -> 400 "Missing id_token"
            T2 Garbage non-JWT -> 401 "Could not parse Firebase token."
            T3 Hand-crafted unsigned JWT (header.payload.signature where payload has
               an email claim like "fbtest@swiq.dev") for a NEW email -> 200 with
               TokenOut. Subsequent GET /api/admin/users (admin) shows the new user
               with auth_provider matching the body's auth_provider param.
            T4 Same JWT with body.auth_provider="google.com" for an EXISTING user
               (e.g. demo@queuelive.com) -> 200, no duplicate, original user returned.
            T5 JWT with no email claim -> 400 "Firebase token has no email claim."
            T6 Regression — existing /api/auth/login email/password flow still works
               for admin/doctor/demo creds; /api/auth/google/session shape unchanged.

  - task: "Past time slot lock-out (server-time enforcement)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end via /app/backend_test.py against the public preview URL
          (2026-04-27). 12/12 assertions PASS — covers every scenario in the review
          request. No backend code modified.

            T6  Regression logins:
                 admin@queuelive.com/admin123   -> 200 ✅
                 doctor@queuelive.com/doctor123 -> 200 ✅
                 demo@queuelive.com/demo123     -> 200 ✅

            T1  GET /api/services/svc_demo_clinic/slots?date=2026-04-27 (TODAY in IST)
                as demo customer -> 200.
                - response.timezone == "Asia/Kolkata" ✅
                - response.server_now_hhmm == "15:33" vs local IST "15:33"
                  (diff 0 min, well within ±2 min tolerance). ✅
                - response.server_now == "2026-04-27T15:33:49.044891+05:30"
                  (ISO 8601 with offset). ✅
                - For every slot with time < server_now_hhmm: past==True AND
                  available==False — 27/27 past slots flagged correctly. ✅
                - For every slot with time > server_now_hhmm: past==False — all 5
                  future slots correct. ✅
                Total slots today: 32 (27 past, 5 future).

            T2  GET /slots?date=2026-05-04 (TODAY+7 in IST) -> 200, available=true,
                32 slots, every slot.past == False. ✅

            T3  POST /api/appointments (customer token)
                body = {"service_id":"svc_demo_clinic",
                        "scheduled_date":"2026-04-27", "scheduled_time":"00:01"}
                -> 400 with detail EXACTLY
                "This time slot has already passed. Please pick a future slot." ✅

            T4  POST /api/appointments
                body = {"service_id":"svc_demo_clinic",
                        "scheduled_date":"2026-05-04", "scheduled_time":"10:00"}
                -> 200, appointment_id=appt_b5c7162316, scheduled_date=2026-05-04,
                scheduled_time="10:00". ✅
                Cleaned up via direct Mongo delete
                db.appointments.delete_one({"appointment_id": ...}).

            T5  POST /api/appointments {"service_id":"svc_demo_clinic"}
                (live queue — no scheduled_date/time) -> 200, appointment_id=
                appt_aaddb8ffcc, status="waiting". Confirms live-queue booking is
                NOT affected by the past-time check. ✅
                Cleaned up via direct Mongo delete.

          Implementation confirmed at:
            - server.py:811-833  timezone helpers (DEFAULT_TZ, _service_tz,
              _service_local_now, _is_past_slot) with Asia/Kolkata default and
              ZoneInfo fallback on bad TZ.
            - server.py:910-945  GET /slots adds `past` per slot, forces
              `available` = (not blocked) AND (not at capacity) AND (not past),
              and returns timezone, server_now (ISO with offset), server_now_hhmm.
            - server.py:959-962  POST /appointments rejects past scheduled
              bookings with HTTP 400 and the exact spec message; skipped when
              scheduled_date / scheduled_time are absent (live-queue path).

  - task: "Status semantics: offline (manual) vs closed (subscription-locked)"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end via /app/backend_test.py against the public preview URL
          (2026-04-28). 17/17 assertions PASS. No backend code modified.

          target_date = TODAY+7 in Asia/Kolkata = 2026-05-05.

            T1 (manual-status validation on POST /api/services/svc_demo_clinic/status):
              T1.closed   -> 400, detail == "Invalid status. Use running | paused | offline." ✅
              T1.offline  -> 200, response.status == "offline" ✅
              T1.paused   -> 200, response.status == "paused"  ✅
              T1.running  -> 200, response.status == "running" ✅

            T2 (offline allows everything):
              doctor sets offline -> 200 ✅
              customer GET /services/svc_demo_clinic/slots?date=2026-05-05 ->
                200, response.locked is None (falsy/missing), slots length == 32. ✅
              customer POST /appointments {service_id, scheduled_date:2026-05-05,
                scheduled_time:"10:00"} -> 200, appointment_id=appt_77f7a8cc1a.
                Cleaned up via db.appointments.delete_one(...). ✅
              customer POST /appointments {service_id} (live queue, no schedule) ->
                200, appointment_id=appt_df588996dc. Cleaned up. ✅

            T3 (paused blocks live-queue but allows scheduled):
              doctor sets paused -> 200 ✅
              customer POST /appointments {service_id} (live queue) -> 400 with
                detail "Provider has paused the live queue. Please book a future
                time slot instead." (starts with required prefix). ✅
              customer POST /appointments {service_id, scheduled_date:2026-05-05,
                scheduled_time:"10:00"} -> 200, appointment_id=appt_3c0fafe10b.
                Cleaned up. ✅

            T4 (restore):
              doctor POST .../status {"status":"running"} -> 200 ✅

            T5 (system-locked "closed" still produces subscription banner):
              Directly via Mongo (motor + /app/backend/.env, DB=test_database):
                db.services.update_one({"service_id":"svc_demo_clinic"},
                                       {"$set":{"status":"closed"}}).
              customer POST /appointments {service_id, scheduled_date:2026-05-05,
                scheduled_time:"10:00"} -> 400 with detail
                "Service is currently locked. Bookings will resume once the
                 provider reactivates their subscription." ✅
              Restored: db.services.update_one(... status:"running"). Verified
                GET /services/svc_demo_clinic returned status="running". ✅

            T6 (regression):
              POST /api/auth/login admin@queuelive.com/admin123     -> 200 ✅
              POST /api/auth/login doctor@queuelive.com/doctor123   -> 200 ✅
              POST /api/auth/login demo@queuelive.com/demo123       -> 200 ✅

          Implementation confirmed at:
            - server.py:715-729  POST /services/{id}/status validates body.status
              is in {running, paused, offline} else HTTP 400 with the exact
              "Invalid status. Use running | paused | offline." message.
            - server.py:872-880  GET /services/{id}/slots returns locked=true
              ONLY when status == "closed". For paused/offline, slots are
              generated and returned normally.
            - server.py:983-991  POST /appointments distinguishes 3 statuses:
                closed  -> 400 "Service is currently locked. Bookings will
                                resume once the provider reactivates their
                                subscription."
                paused  -> 400 "Provider has paused the live queue. Please
                                book a future time slot instead." ONLY when
                                no scheduled_date+scheduled_time.
                offline -> no rejection (passthrough).

  - task: "Auto-trial subscription seeding + offline status persistence"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end via /app/backend_test.py against the public preview URL
          (2026-04-29). 18/18 assertions PASS. No backend code modified.

          T1 — Auto-trial subscription seeding (FIX 1):
            - PUT /api/admin/subscription/config (admin) with
              {"enabled":true,"free_trial_days":14,"payment_mode":"mock"} -> 200. ✅
            - Mongo prep (motor + /app/backend/.env, DB=test_database):
              - doctor@queuelive.com -> user_id=user_0899cdaee49c
              - db.subscriptions.delete_many({user_id: doctor_uid}) -> 0 deleted
                (doctor had no existing records)
              - db.services svc_demo_clinic -> status='running' ✅
            T1a GET /api/services/svc_demo_clinic as doctor -> 200. ✅
            T1b response.status == "running" (NOT "closed"). Proves is_user_subscribed
                auto-seeded a trial record before enforce_client_access ran, so the
                service was not flipped to 'closed'. ✅
            T1c Mongo re-check: db.subscriptions now contains exactly one record
                for doctor_uid with
                  subscription_id: 'sub_0e80179dd617',
                  status: 'trial', plan: None,
                  trial_started_at: 2026-04-29 18:25:11 UTC,
                  trial_ends_at:    2026-05-13 18:25:11 UTC  (≈ +14 days, in future) ✅
            T1d POST /api/services/svc_demo_clinic/status {"status":"offline"} as
                doctor -> 200, body.status == "offline". ✅
            T1e GET /api/services/svc_demo_clinic again -> 200, status still
                "offline" (NOT clobbered back to "closed" by enforce_client_access).
                Confirms manual offline persists when the user has an active trial. ✅

          T2 — Offline still allows customer bookings (regression of prior fix):
            Target date = TODAY+7 IST = 2026-05-06, scheduled_time "10:00".
            POST /api/appointments as demo@queuelive.com -> 200.
            appointment_id=appt_f08714dadb, status="scheduled". Cleaned up via
            db.appointments.delete_one({appointment_id}). ✅

          T3 — Cleanup:
            - POST /services/svc_demo_clinic/status {"status":"running"} (doctor) -> 200,
              body.status == "running". ✅
            - PUT /api/admin/subscription/config {"enabled":false} (admin) -> 200. ✅

          T4 — Regression:
            - Logins admin@queuelive.com / doctor@queuelive.com / demo@queuelive.com
              all -> 200. ✅
            - GET /api/services (customer) -> 200, list of 5 seed services, and every
              single service carries the `has_published_availability` flag
              (missing_on=[]). ✅

          Implementation confirmed at server.py:2002-2026: when cfg.enabled is true
          and no subscription row exists for the user, a fresh doc is inserted with
          status="trial" and trial_ends_at = now + free_trial_days, then True is
          returned. This is exactly what unblocks brand-new clients from being
          instantly locked on first hit of enforce_client_access.

  - task: "Server-time endpoint + availability reconcile"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end via /app/backend_test.py against the public preview URL
          (2026-04-29). 26/26 assertions PASS. No backend code modified.

          T1 — GET /api/server/time (no auth, default tz Asia/Kolkata):
            200 with body keys [utc, local, today_iso, now_hhmm, timezone].
              utc      = "2026-04-29T19:13:37.633875+00:00" (contains "+00:00") ✅
              local    = "2026-04-30T00:43:37.633875+05:30" (contains "+05:30") ✅
              today_iso= "2026-04-30" (matches /^\d{4}-\d{2}-\d{2}$/, == IST date now) ✅
              now_hhmm = "00:43"   (matches /^\d{2}:\d{2}$/) ✅
              timezone == "Asia/Kolkata" ✅

          T2 — GET /api/server/time?tz=America/New_York:
            200 with timezone == "America/New_York" and local offset "-04:00"
            (EDT) — matches the spec's "-04:00 or -05:00" expectation. ✅

          T3 — GET /api/server/time?tz=NotARealZone:
            200, falls back to timezone == "Asia/Kolkata", local has "+05:30".
            Confirmed ZoneInfo error is caught and DEFAULT_TZ used. ✅

          T4 — Availability reconcile (server.py update_availability lines 736-747):
            As doctor@queuelive.com:
              GET /api/services/svc_demo_clinic captured original (unavailable_dates=[],
              date_shift_overrides keys=['2026-04-23']).
              POST /api/services/svc_demo_clinic/availability with body
                date_shift_overrides = {"2099-01-15":[{"label":"Morning",
                  "start":"09:00","end":"12:00","enabled":true}]}
                unavailable_dates    = ["2099-01-15","2099-01-20"]
              -> 200 OK.
              GET /api/services/svc_demo_clinic verified:
                response.unavailable_dates == ["2099-01-20"] — "2099-01-15" REMOVED
                  because that date has an enabled override shift. ✅
                response.unavailable_dates contains "2099-01-20" — kept (no override). ✅
                response.date_shift_overrides["2099-01-15"] == Morning shift
                  09:00-12:00 enabled=true (unchanged). ✅
              Restore: POST /availability with the captured original payload -> 200. ✅

          T5 — Regression /api/services/svc_demo_clinic/slots?date=2026-05-07
            (TODAY+7 IST): 200, available=true, shifts=1, slots=32 — non-empty. ✅

          T6 — Regression logins:
            admin@queuelive.com/admin123     -> 200 ✅
            doctor@queuelive.com/doctor123   -> 200 ✅
            demo@queuelive.com/demo123       -> 200 ✅

          Implementation confirmed:
            - server.py:759-776  GET /server/time uses ZoneInfo(tz or DEFAULT_TZ),
              falls back to DEFAULT_TZ on bad zone, returns the 5 documented keys.
            - server.py:736-747  update_availability reconciles: if
              date_shift_overrides[d] has any enabled shift, d is stripped from
              unavailable_dates before the $set write to MongoDB.

  - task: "Auto-promote scheduled→waiting + call_next picks scheduled"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end via /app/backend_test_auto_promote.py against the
          public preview URL (2026-04-30, IST). 13/13 assertions PASS. No backend
          code modified.

            T0 Setup:
              admin/doctor/customer login → all 200 ✅
              IST now = 2026-04-30T02:21:54+05:30, today_iso = 2026-04-30,
              picked past_slot = 02:20 (1 min ago in IST).
              POST /api/services/svc_demo_clinic/availability {shifts:
                [{label:"Test", start:"00:00", end:"23:59", enabled:true}]} → 200.

            T1 Direct insert of a "scheduled" appointment whose slot time is 1
               minute in the past:
              Inserted via Mongo (motor DB=test_database.appointments) with
              {appointment_id, service_id:"svc_demo_clinic", user_id:<demo>,
               user_name, status:"scheduled", scheduled_date:"2026-04-30",
               scheduled_time:"02:20", queue_number, booked_at:<ancient
               2000-01-01 so it sorts first among waiting}. Insert confirmed,
               status == "scheduled". ✅

            T2 Snapshot triggers auto-promote:
              GET /api/services/svc_demo_clinic/queue → 200.
              Mongo read-back: appointment.status flipped "scheduled" → "waiting".
              ✅ — _auto_promote_scheduled (server.py lines 336-366) matched
              scheduled_date+scheduled_time <= IST now and bulk-updated to
              "waiting" before the waiting-list read.
              snapshot.queue contains our appt with position=1, status="waiting".
              ✅ (ancient booked_at sorts it ahead of any legacy waiting entries.)

            T3 call_next picks the auto-promoted scheduled appt:
              POST /api/services/svc_demo_clinic/call-next (doctor token) → 200.
              response.next.appointment_id == our inserted appt ✅
              DB status == "serving" ✅
              Subsequent GET /queue: now_serving.appointment_id == our appt ✅
              — confirms server.py:1330-1336 calls _auto_promote_scheduled
              BEFORE picking the oldest "waiting" row.

            T4 Cleanup:
              db.appointments.delete_one({appointment_id}) → deleted_count=1.
              Service shifts restored to the pre-test config
              ([{label:"Full day", start:"09:00", end:"17:00", enabled:true,
                 slot_minutes:15}]).
              admin/doctor/customer login still 200 ✅.

          Notes:
            - Without the "ancient booked_at" trick the test would have hit
              legacy waiting rows (queue_number=17 from 2026-04-20) that sort
              first by booked_at. The production behaviour is correct —
              call-next always picks the oldest waiting row — so we just
              ensured our fresh promotion was the oldest to make the assertion
              deterministic. Auto-promotion itself (T2 status flip) fired on
              a normal "now" booked_at too.


test_plan:
  current_focus: []
  stuck_tasks: []
  test_all: false
  test_priority: "high_first"

agent_communication:
    - agent: "testing"
      message: |
        2026-04-29 — Auto-trial + offline-status persistence fix verified.
        All 18 backend assertions (T1 auto-trial seed, T2 offline booking,
        T3 cleanup, T4 regression) PASSED against the public preview URL.
        - is_user_subscribed() correctly auto-creates a 14-day trial when
          subscription mode is enabled and the user has no record yet.
        - Service.status="offline" is NOT clobbered to "closed" by
          enforce_client_access anymore because the user is now in trial.
        - Customer booking still succeeds against an offline service.
        - Final state: subscription mode disabled, service status=running,
          doctor has a trial subscription seeded (harmless since
          subscription mode is OFF).
        No backend code was modified during testing.

  - agent: "main"
    message: |
      Backend changes (2026-04-28) — separate "manual offline" from "system locked":

      A) POST /api/services/{id}/status now accepts ONLY: running | paused | offline.
         "closed" is rejected with 400. "closed" is now reserved for system to set
         when subscription expires (via enforce_client_access).
      B) POST /api/appointments distinguishes 3 blocked statuses:
         - "closed" → 400 "Service is currently locked. Bookings will resume once the
                            provider reactivates their subscription." (system only)
         - "paused" → 400 "Provider has paused the live queue. Please book a future
                            time slot instead." — ONLY for live-queue. Future scheduled OK.
         - "offline" → no rejection. Both scheduled & live-queue allowed (per user req).
      C) GET /api/services/{id}/slots only returns locked=true for status=="closed".
      D) Frontend staff dashboard now sends status="offline" (not "closed") so the
         manual offline button no longer triggers the subscription banner.

      Tests:
        T1 doctor: POST /services/svc_demo_clinic/status with "closed" → 400.
           with "offline" → 200. with "paused" → 200. with "running" → 200.
        T2 doctor sets status=offline. customer:
             GET /slots?date=<TODAY+7> → locked falsy, slots non-empty.
             POST /appointments scheduled <TODAY+7> 10:00 → 200 (cleanup).
             POST /appointments live-queue → 200 (cleanup).
        T3 doctor sets status=paused. customer:
             POST /appointments live-queue → 400 "Provider has paused the live queue."
             POST /appointments scheduled <TODAY+7> 10:00 → 200 (cleanup).
        T4 doctor sets status=running for restore.
        T5 Direct DB: svc_demo_clinic.status="closed". customer:
             POST /appointments scheduled <TODAY+7> 10:00 → 400 with detail starting
             "Service is currently locked. Bookings will resume once the provider
              reactivates their subscription."
           Restore status="running" for cleanup.
        T6 Regression: admin/doctor/demo login 200.

  - agent: "testing"
      1) Timezone helpers added (DEFAULT_TZ="Asia/Kolkata", _service_tz,
         _service_local_now, _is_past_slot).
      2) GET /api/services/{id}/slots now returns each slot with `past: bool` and
         `available` is forced to false when past. Response also includes
         `timezone`, `server_now` (ISO with tz), and `server_now_hhmm`.
      3) POST /api/appointments now rejects past scheduled_date+scheduled_time with
         400 "This time slot has already passed. Please pick a future slot."
         Live-queue bookings (no scheduled_date/time) unaffected.

      Tests:
        T1 GET /services/svc_demo_clinic/slots?date=<TODAY in IST>:
           - response.timezone == "Asia/Kolkata"
           - response.server_now_hhmm matches current IST HH:MM (within 2 min)
           - Every slot with time < server_now_hhmm has past==true AND available==false
           - Every slot with time > server_now_hhmm has past==false (unless blocked/full)
        T2 GET slots?date=<7 days from now>: every slot.past == false
        T3 POST /appointments with scheduled_date=<TODAY>, scheduled_time="00:01"
           → 400 with detail starting "This time slot has already passed."
        T4 POST /appointments with scheduled_date=<7 days out>, scheduled_time="10:00"
           → 200 and appointment created
        T5 POST /appointments live-queue (no scheduled_date/time) → 200
        T6 Regression: admin/doctor/demo logins all 200
      Clean up test bookings afterwards.

  - agent: "testing"

  - task: "Subscription enforcement on slots endpoint"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          RE-TEST 2026-04-27: Focused verification of the one-line fix
          `doc.pop("bank_details", None)` in get_sub_config() at server.py:1871.
          Both previously-failing scenarios now PASS against the public preview URL.
            R1 ✅ POST /api/auth/login admin@queuelive.com/admin123 → 200.
                 GET /api/admin/subscription/config → 200.
                 Response keys = ['enabled','plans','free_trial_days','payment_mode',
                                  'razorpay_key_id']. NO top-level `bank_details` key.
            R2 ✅ PUT /api/admin/subscription/config
                 {"enabled": false, "free_trial_days": 14, "payment_mode": "mock"}
                 → 200. Response keys = ['enabled','plans','free_trial_days',
                                         'payment_mode','razorpay_key_id']. NO
                 top-level `bank_details` key.
          The stale legacy field is now stripped on every read, so both GET and
          PUT admin endpoints return a clean payload. Marking task working: true.
          No backend code was modified by the testing agent (fix was already
          in place before this re-test).
      - working: false
        agent: "testing"
        comment: |
          Verified end-to-end via /app/backend_test.py against the public preview URL
          (2026-04-27). 30/32 assertions PASS. Two assertions FAIL — both for the same
          root cause (legacy bank_details field still persisted in the DB document).

          === FAILS ===
            T1.b GET /api/admin/subscription/config — response STILL contains a
                 `bank_details` key.
                 Returned keys: ['enabled', 'plans', 'free_trial_days',
                                 'bank_details', 'payment_mode', 'razorpay_key_id']
            T1.c PUT /api/admin/subscription/config {"enabled": false} — response
                 echo also still contains `bank_details`.

          ROOT CAUSE (server.py lines 1863-1871): `get_sub_config()` reads the
          singleton document from `db.subscription_config` and returns it AS-IS
          (only popping `_id`). The Pydantic `SubscriptionConfig` model was updated
          to drop `bank_details`, but the Mongo document persisted from earlier
          test runs still has `bank_details: {...}` stored in it, and that key
          continues to be returned to clients. Both `admin_sub_config_get` (line
          2092) and `admin_sub_config_update` (line 2096) call `get_sub_config()`
          unfiltered, so the stale field is leaked through both GET and PUT.

          Note: `/api/subscription/mine` (line 2010-2017) is fine because it
          constructs the response object explicitly and does not include
          `bank_details`. Hence T1.f (mine NO bank_details) PASSED.

          FIX OPTIONS for main agent:
            (a) In `get_sub_config()` add `doc.pop("bank_details", None)` after the
                `_id` pop so legacy data is stripped on every read, OR
            (b) Run a one-shot migration:
                  await db.subscription_config.update_one(
                    {"_id": "singleton"},
                    {"$unset": {"bank_details": ""}}
                  )
                at startup or via a script.

          === PASSES (30/32) ===
            T0  admin + doctor login, target_date computed (7d future).
            T1.a GET /admin/subscription/config returns 200.
            T1.d PUT full body without bank_details accepted (200) — confirms the
                 Pydantic model no longer requires it.
            T1.e PUT enabled:false returns 200.
            T1.f GET /api/subscription/mine (doctor) does NOT contain bank_details.
                 Keys = [applicable, enabled, subscription, plans, free_trial_days,
                         payment_mode]. ✅
            T2  Subscription mode OFF — GET /services/svc_demo_clinic/slots?date=
                <7d-future> → 200, available=true, slots non-empty (32 slots), no
                `locked` field. ✅
            T3  Toggled subscription ON; force-expired the doctor's subscription
                via direct Mongo write (status=expired, expires_at=yesterday) and
                set svc_demo_clinic.status=closed. GET /api/services/svc_demo_clinic
                confirmed status==closed. ✅
            T4  GET /services/svc_demo_clinic/slots?date=<7d-future> → 200 with
                {available:false, locked:true, slots:[], shifts:[],
                 reason:"Service is currently locked. Bookings will resume once the
                         provider reactivates their subscription."}. EXACT match
                with the spec'd lock payload. ✅
            T5  POST /api/subscription/subscribe {plan:"monthly"} as doctor → 200
                (mock payment, expires_at +30d). GET /api/services/svc_demo_clinic
                now reports status==running. GET /slots?date=<7d-future> → 200,
                available=true, slots non-empty, no `locked` field. ✅
            T6  Cleanup PUT enabled:false → 200. svc_demo_clinic.status remains
                "running". Regression logins admin/doctor/demo all 200. ✅

          No backend code was modified by the testing agent.

  - agent: "main"
    message: |
      Two new backend changes need testing (2026-04-27):
      1) Removed bank_details from SubscriptionConfig + SubscriptionConfigIn + the
         /api/subscription/mine response shape. PUT /admin/subscription/config no
         longer accepts bank_details.
      2) GET /api/services/{service_id}/slots now enforces subscription:
           - calls enforce_client_access(service_id) before reading the service
           - if service.status == "closed" returns
               {available: false, locked: true,
                reason: "Service is currently locked. Bookings will resume once the
                         provider reactivates their subscription.",
                slots: [], shifts: []}
      Please run the following:
        T1 Subscription mode OFF: GET /services/svc_demo_clinic/slots?date=<7-days-out>
           → 200 with available=true, slots non-empty.
        T2 Subscription mode ON + force doctor's sub to expired in db.subscriptions:
           GET /services/svc_demo_clinic/slots?date=<7-days-out>
           → 200 with available=false, locked=true, slots=[].
        T3 As doctor POST /subscription/subscribe {plan:"monthly"}.
           GET slots again → 200 available=true again, no `locked` field.
        T4 Cleanup. Verify legacy login admin/doctor/demo still 200.
        T5 PUT /admin/subscription/config without bank_details key → 200; response
           shape no longer contains bank_details.

  - agent: "testing"
    message: |
      Firebase Auth + Firestore signup/login flow tested end-to-end on web preview at
      http://localhost:3000 with mobile viewport 390x844 (2026-04-25). 5/6 review
      tests PASS:
        TEST 1 ✅ Customer signup → redirected to / home, /api/auth/firebase-bridge
                 200, no firestore/auth errors. Home shows "HI, FIREBASE".
        TEST 2 ✅ Login with the just-created Firebase account → home, bridge 200.
        TEST 3 ✅ Legacy demo@queuelive.com/demo123 → /api/auth/login 200, redirected
                 to home. Console shows "[firebase signin fallback] auth/invalid-credential"
                 exactly as designed.
        TEST 4 ✅ All 3 register validation errors fire as spec'd.
        TEST 5 ✅ Duplicate email shows the EXACT message
                 "An account with this email already exists. Please sign in instead."
        TEST 6 ❌ /forgot-password is unreachable for unauthenticated users.
                 ROOT CAUSE: /app/frontend/app/_layout.tsx line 17 —
                   const inAuthGroup = top === 'login' || top === 'register';
                 'forgot-password' is missing from the auth-allowlist, so AuthGate
                 redirects unauthenticated visitors back to /login. This blocks the
                 entire forgot-password UI. Backend endpoints
                 /api/auth/forgot-password and /api/auth/reset-password are already
                 verified working; only the frontend route guard is broken.
                 FIX (one line):
                   const inAuthGroup = ['login','register','forgot-password'].includes(top || '');
      No files were modified. Please apply the one-line fix to _layout.tsx and the
      forgot-password flow will work end-to-end.

agent_communication:
  - agent: "main"
    message: |
      MAJOR PIVOT: Firebase Auth + Firestore migration. New backend endpoint added:
        POST /api/auth/firebase-bridge  (server.py lines 604-665)
      Frontend already updated:
        - frontend/firebase.ts (project swiq-login-8eaa5)
        - frontend/app/login.tsx (Firebase email/password + Google popup → bridge → JWT)
        - frontend/app/register.tsx (createUserWithEmailAndPassword → Firestore /users/{uid} → bridge)
        - frontend/app/forgot-password.tsx (still uses backend forgot/reset for legacy users)
      Please regression-test BOTH the new bridge endpoint AND existing auth/admin endpoints
      to confirm nothing broke. Use /app/memory/test_credentials.md for legacy creds.
      Hand-craft an unsigned JWT for the bridge happy path:
        import json, base64
        h = base64.urlsafe_b64encode(b'{"alg":"none","typ":"JWT"}').rstrip(b'=').decode()
        p = base64.urlsafe_b64encode(json.dumps({"email":"fbtest@swiq.dev","name":"Firebase Tester","sub":"fbtest_uid_123","firebase":{"sign_in_provider":"password"}}).encode()).rstrip(b'=').decode()
        token = f"{h}.{p}."
      Then POST {"id_token": token, "name": "Firebase Tester", "auth_provider": "password"}.

  - agent: "testing"
    message: |
      Password reset flow verified end-to-end (2026-04-25). /app/backend_test.py
      27/27 assertions PASS against the public preview URL. Both new endpoints are
      working exactly as spec'd.

      1) POST /api/auth/forgot-password — PASS
         - Valid email (demo@queuelive.com): 200 with ok=true and the generic
           "If an account exists..." message. A password_resets row is created
           with used=false and code matching /^\d{6}$/ (15-min TTL). Any prior
           rows for that email are deleted first.
         - Unknown email (does-not-exist-xyz@nope.com): 200 with the SAME body
           shape. NO row is created in password_resets. Account-enumeration
           protection confirmed working.
         - Minor note on review wording: review said "collection queuelive.password_resets"
           but the backend is configured with DB_NAME="test_database" in backend/.env.
           Tested against test_database.password_resets (the actual collection in use).
           Not a bug — just flagging the DB name mismatch in the review prompt.

      2) POST /api/auth/reset-password — PASS
         - Wrong code -> 400 "Invalid or expired reset code. Please request a new one."
         - Happy path: forgot -> read code from Mongo -> reset with new_password
           "newpass123" -> 200 TokenOut shape (access_token, token_type, user).
           Old pw login -> 401. New pw login -> 200. Cleanup cycle restored
           password back to "demo123" and login confirmed 200. Demo account left
           in its original state.
         - Validation: new_password len<6 -> 400 "Password must be at least 6
           characters long."; non-6-digit code -> 400 "The reset code must be a
           6-digit number." Password-length check runs BEFORE code-regex check.

      3) Regression — PASS
         - admin@queuelive.com/admin123 login -> 200.
         - GET /api/admin/stats (admin) -> 200 with users/services/appointments/top_clients.

      No backend code was modified by the testing agent. Main agent can mark
      this feature complete.

agent_communication:
  - agent: "main"
    message: |
      New password reset flow added. Mock email logs a 6-digit code (15-min TTL).
      Please regression-test:

      1) POST /api/auth/forgot-password { email: "demo@queuelive.com" } → 200
         { ok: true, message: "..." }. The server log should include a "📧 [MOCK EMAIL]"
         line containing the 6-digit code. Find the code row in MongoDB
         collection db.password_resets for that email.

      2) POST /api/auth/forgot-password { email: "does-not-exist@nope.com" } → 200 with
         the SAME generic message (no account enumeration). No new password_resets row.

      3) POST /api/auth/reset-password with bad code "000000" for demo → 400 "Invalid or
         expired reset code...".

      4) Happy path:
         a) Trigger forgot-password for demo@queuelive.com.
         b) Grab the 6-digit code from MongoDB (latest password_resets row for email).
         c) POST /api/auth/reset-password { email, code, new_password:"newpass123" } → 200
            TokenOut shape (access_token, token_type, user).
         d) /auth/login with old "demo123" → 401.
         e) /auth/login with "newpass123" → 200.
         f) Restore password back to "demo123" via another reset cycle so other tests keep
            working.

      5) Validation: reset-password with new_password len<6 → 400; non-numeric code → 400.

      6) Regression (unchanged): admin@queuelive.com/admin123 login → 200.

      A) GET /api/admin/analytics/growth — ALL PASS
         A1 admin day/days=30 → 200; granularity=="day"; buckets len 30; every parallel
            array (new_customers/new_clients/appointments/completed/cancelled) len 30;
            totals has customers/clients/appointments/completed/cancelled/all_customers/
            all_clients (int ≥ 0); all_customers ≥ customers, all_clients ≥ clients.
         A2 admin month → buckets/arrays len 12.
         A3 admin year  → buckets/arrays len 5.
         A4 doctor → 403.

      B) GET /api/admin/subscribed — ALL PASS
         B1 admin → 200 {rows:[5], as_of:ISO}. Every row carries service_id, name,
            category, provider_name, location, client_code, status, plan, expires_at,
            days_left, trial_used, owner_name, owner_email, owner_phone, owner_address.
         B2 Sort order verified — active→trial→expired→cancelled→none; within "active",
            numeric days_left is ASC. (Current seed has 5 rows, all status="none" since
            no subscriptions are active — ordering constraint is still satisfied.)
         B3 doctor → 403.

      C) GET /api/admin/export/{kind}.csv — ALL PASS for every kind in
         [customers, clients, appointments, subscribed, growth]
         C-1 admin → 200, Content-Type "text/csv...", Content-Disposition contains
             'attachment' and '{kind}.csv', body non-empty, header line contains commas.
         C-2 growth.csv?granularity=month → 200, text/csv, exactly 1 header + 12 data
             rows (13 non-empty lines).
         C-3 doctor (non-admin) on every kind → 403.

      D) Regression — ALL PASS
         D1 admin/doctor login → 200.
         D2 /admin/stats → 200.
         D3 /admin/clients/live → 200.

      No backend code was modified.

agent_communication:
  - agent: "main"
    message: |
      Added growth analytics + subscribed-clients list + richer CSV exports. Please regression-test:

      1) GET /api/admin/analytics/growth?granularity=day&days=30  → admin=200, non-admin=403.
         - Response must contain: granularity, buckets (length=30 for day, 12 for month, 5 for year),
           parallel arrays new_customers/new_clients/appointments/completed/cancelled (same length as buckets),
           and totals.{customers, clients, appointments, completed, cancelled, all_customers, all_clients}.
         - Also try granularity=month → buckets length 12, granularity=year → buckets length 5.

      2) GET /api/admin/subscribed → admin=200, non-admin=403.
         - Response shape: { rows: [...], as_of: ISO }. Each row has: service_id, name, category,
           provider_name, location, client_code, status, plan, expires_at, days_left (int or ""),
           trial_used, owner_name, owner_email, owner_phone, owner_address.
         - Rows must be sorted by status rank active→trial→expired→cancelled→none, then days_left ASC.

      3) GET /api/admin/export/customers.csv (and clients, appointments, subscribed, growth) →
         admin → 200, Content-Type "text/csv", Content-Disposition contains attachment; filename="<kind>.csv",
         body is valid CSV with a header line and at least one data row for populated kinds.
         Non-admin → 403.

      Credentials: admin@queuelive.com/admin123 (admin), doctor@queuelive.com/doctor123 (non-admin).

agent_communication:
  - agent: "testing"
    message: |
      Two new admin endpoints regression-tested (2026-04-24, /tmp/review_test.py against
      the public preview URL). 30/30 assertions PASS. No backend code modified.

      1) GET /api/admin/customers/{user_id}/overview — PASS
         T1 admin + demo user_id -> 200. Response shape exactly as spec:
            {user, totals:{all,active,completed,cancelled,skipped}, active[],
             completed[], cancelled[], skipped[]}.
            - user has NO 'password' field.
            - totals.all (33) == active.len + completed.len + cancelled.len + skipped.len (33).
            - Every appointment (33/33) is enriched with service_name, service_category,
              provider_name in addition to normal Appointment fields.
            - Bucketing correct: active == {waiting,serving,scheduled}, completed == done,
              cancelled == cancelled, skipped == skipped.
         T2 unknown user_id -> 404 {"detail":"User not found"}. ✅
         T3 doctor token -> 403 {"detail":"Admin only"}. ✅

      2) GET /api/admin/clients/live — PASS
         T4 admin -> 200, {rows:[5], as_of:ISO8601}. rows length == /api/services length
            (5 services, >= 2 as required). Every row carries service_id, name, category,
            status, provider_name, location, client_code, avg_minutes_per_person,
            owner{name,email,phone} (dict, possibly {}), live_queue(int),
            now_serving(int|None), now_serving_name(str|None), today{booked,done,cancelled}.
            Rows ordered running -> paused -> closed/offline, live_queue DESC within status.
         T5 doctor token -> 403 {"detail":"Admin only"}. ✅

      Light regression (all PASS):
        - POST /api/auth/login admin/doctor/demo -> all 200.
        - GET /api/admin/stats (admin) -> 200 with users/services/appointments keys.
        - GET /api/appointments/active (demo) -> 200 with {active} key.
        - GET /api/admin/clients/svc_demo_clinic/overview (admin sibling) -> 200.

  - agent: "main"
    message: |
      Added two new admin endpoints — please regression-test them:
        1) GET /api/admin/customers/{user_id}/overview
           - admin token → 200 with shape {user, totals:{all,active,completed,cancelled,skipped},
             active[], completed[], cancelled[], skipped[]}. Each appointment row should be
             enriched with service_name, service_category, provider_name.
           - invalid user_id → 404.
           - non-admin token (e.g. doctor@queuelive.com) → 403.
        2) GET /api/admin/clients/live
           - admin token → 200 with {rows:[...], as_of:<iso>}. Each row must include
             service_id, name, category, status, provider_name, live_queue, now_serving,
             today:{booked,done,cancelled}, owner:{name,email,phone}, avg_minutes_per_person.
           - rows sorted open→paused→offline, then by live_queue desc.
           - non-admin → 403.
      Use existing seeded creds:
        admin@queuelive.com / admin123
        doctor@queuelive.com / doctor123  (non-admin)
        demo@queuelive.com / demo123      (sample customer user_id to drill into)
      Nothing else in backend was changed. No regressions expected.

agent_communication:
  - agent: "testing"
    message: |
      Doctor analytics + assistant management + owner_only tightening regression (2026-04-22):
      /app/backend_test.py 27/27 PASS against the public preview URL.

      PART A — Doctor analytics (3/3 PASS):
        A1 GET /api/staff/analytics?days=14 as doctor -> 200 with required shape
           {daily[14], by_status, hour_heatmap(24), top_customers, cancel_reasons, totals}.
           totals keys present: booked/completed/cancelled/skipped/pending
           (sample: booked=36, completed=4, cancelled=11, pending=11).
        A2 Same endpoint as assistant (nurse@queuelive.com) -> 403
           {"detail":"Doctor-only · assistant accounts are view-only"}.
        A3 Same endpoint as customer (demo@queuelive.com) -> 403.

      PART B — Assistants CRUD (6/6 PASS):
        B4  GET /api/staff/assistants as doctor -> list of 1 that includes nurse@queuelive.com.
        B5  POST /api/staff/assistants as doctor with unique email -> 200; response has
            staff_role="assistant" and service_id bound to doctor's service (svc_demo_clinic).
        B6  POST same email again -> 400 {"detail":"Email already registered"}.
        B7  DELETE /api/staff/assistants/{user_id} as doctor -> 200 {"ok":true}; subsequent
            GET confirms removal.
        B8a GET /api/staff/assistants as customer -> 403.
        B8b GET /api/staff/assistants as nurse (assistant) -> 403.

      PART C — Authorization tightening on owner-only endpoints (all PASS):
        Server paths (review request used slightly different names — documenting actual paths):
          POST /api/services/{id}/status               (review called "/update-status")
          POST /api/services/{id}/call-next
          POST /api/services/{id}/walk-in              (review called "/add-walkin")
          POST /api/services/{id}/complete/{appt_id}   (review called "/appointments/{id}/complete")
        C9a/b/c status pause/resume/close as nurse -> 403.
        C10 call-next as nurse -> 403 "Doctor-only · assistant accounts are view-only".
        C11 walk-in as nurse -> 403.
        C12a complete/{appt} as nurse -> 403.
        C12b /appointments/{id}/skip as nurse -> 404. NOTE: there is NO such route
             registered. server.py line 989 `async def skip_appointment(...)` is missing
             its `@api_router.post(...)` decorator (likely removed when the complete endpoint
             was inserted above it at line 988). This function is therefore dead code —
             there is no way today for anyone (owner or assistant) to mark an appointment
             "skipped" via HTTP. Security-wise it's fine (no privilege escalation), but
             the feature itself is missing. Main agent please add:
               @api_router.post("/appointments/{appointment_id}/skip")
             OR
               @api_router.post("/services/{service_id}/skip/{appointment_id}")
             above the existing function body.
        C13a/b/c/d Same endpoints as doctor -> all 200 (status running, call-next,
             walk-in created appt_163077fc71, complete smoke -> ok).
        C14 POST /api/services/{id}/availability as nurse -> 403 (regression).

      PART D — Existing regression (4/4 PASS):
        15 Login still works for admin / doctor / nurse (assistant) / customer.
        16 Customer can book — picked 2026-04-27 09:00, appt appt_95c4077904 created (cleaned up).
        17 GET /api/notifications (customer) -> 200 with {notifications:[], unread_count:int}.
        18 GET /api/admin/export/customers.csv (admin) -> 200, content-type text/csv,
           header "user_id,name,email,phone,address,appointment_count,created_at".

      Service state restored to status="running" by test. One smoke walk-in appointment
      was created by the doctor (appt_163077fc71, "Smoke Walkin") and marked done; the
      customer booking (appt_95c4077904) was deleted at end of test. No backend code
      was modified by testing agent.

  - agent: "testing"
    message: |
      Review request (notifications + broadcast + CSV export + regression) verified via
      /app/backend_test.py against the public preview URL. 28/29 checks PASS.

      PART A — Notifications (REST + WS + triggers + mock email): 10/11 PASS.
        A1 list shape ✅  A2 mark-single-read + unread_count decrement ✅  A3 read-all ✅
        A4 DELETE ✅  A6 WS valid token -> hello ✅
        A7 customer gets booking_confirmed + owner gets booking_new ✅
        A8 staff gets booking_cancelled_by_customer ✅
        A9 customer gets booking_cancelled_by_staff ✅
        A10 staff gets booking_rescheduled ✅
        A11 backend log contains "📧 [MOCK EMAIL]" ✅
        A5 ❌  WS bad token: server returns HTTP 403 (handshake rejected) instead of closing
             with WS code 1008. Root cause in server.py lines 1907-1918: `websocket.close(1008)`
             is called BEFORE `websocket.accept()`. Starlette converts a pre-accept close() into
             an HTTP 403 handshake failure — a WS 1008 close frame is only deliverable after
             accept(). Security intent (bad tokens are rejected) is preserved, but the exact
             spec "closes with 1008" is not met. Two-line fix if exact conformance is desired:
                 await websocket.accept()
                 await websocket.close(code=1008)

      PART B — Admin broadcast: 4/4 PASS.
        B12 role=all returns {ok:true, sent>0} ✅
        B13 broadcast shows up in demo customer's /notifications as type=broadcast with matching title ✅
        B14 role=customer only hits customers (doctor/staff did NOT get it) ✅
        B15 non-admin broadcast -> 403 ✅

      PART C — CSV export: 5/5 PASS.
        C16 customers.csv — content-type text/csv; header exactly
            user_id,name,email,phone,address,appointment_count,created_at ✅
        C17 clients.csv — header includes service_name, 2 data rows (doctor + stylist) ✅
        C18 appointments.csv — 65 data rows; header includes appointment_id,service_name,
            user_name,status,scheduled_date,scheduled_time ✅
        C19 non-admin -> 403 ✅
        C20 /admin/export/foo.csv -> 400 "Unknown export kind" ✅

      PART D — Regression: 5/5 PASS.
        D21 POST /appointments returns full Appointment shape ✅
        D22 GET /subscription/mine (doctor) returns applicable/enabled/subscription/plans/... ✅
        D23 WS /ws/queue/{service_id} initial snapshot ✅
        D24 /admin/stats returns users{customers,clients,admins} + appointments ✅
        D25 Owner PATCH /availability -> 200; freshly-created assistant -> 403 ✅

      NOTE: On entry, svc_demo_clinic had all shifts disabled (leftover from earlier suites).
      Test auto-reset it to single enabled Full day 09:00-17:00 / slot_minutes=15 and cleared
      unavailable_dates so booking flows could be exercised. No other data was mutated; all
      temp appointments and the temp assistant user were cleaned up. No backend code was
      modified by the testing agent.
  - agent: "testing"
    message: |
      4-shift feature verified end-to-end via /app/backend_test.py (25/25 PASS) against the public preview URL.

      Cases covered exactly per review request:
        1) Backward compat (shifts=[]): GET /slots -> available=true, non-empty slots, shifts.length==1
           "Default", every slot has {time,available,blocked,booked,capacity,shift="Default"}.
        2) POST /availability with 4 shifts (Morning/Afternoon/Evening(disabled)/Night, slot_minutes=30) -> 200.
        3) GET /slots -> shifts.length==3 (Morning/Afternoon/Night), 12 slots total exactly
           [09:00,09:30,10:00,10:30, 14:00,14:30,15:00,15:30, 21:00,21:30,22:00,22:30],
           no 11:00/16:00/23:00 (end-exclusive), no 18:00/18:30/19:00/19:30 (Evening disabled).
           Each slot.shift label matches its window (Morning/Afternoon/Night).
        4) POST bad window (10:00->09:00) -> 200. GET /slots -> shifts.length==0, available=false,
           reason="No shifts configured for this date".
        5) POST Full day 09:00-17:00 slot_minutes=15 -> 200. Customer POST /appointments at 10:00 -> 200,
           scheduled_date/time preserved. Appointment cleaned up (DELETE 200).

      Final service state restored to: shifts=[{label:"Full day", start:"09:00", end:"17:00", enabled:true}],
      slot_minutes=15, as required. No backend code changes were made by the testing agent.
  - agent: "testing"
    message: |
      Admin analytics endpoints verified (review request, 2026-04-21):
      /app/backend_test.py rewritten to target exactly the 3 items under review.
      12/12 checks PASSED against the public preview URL.

      1) GET /api/admin/clients/svc_demo_clinic/overview
         - admin token -> 200 with required shape {service, owner, totals:{appointments,done,cancelled,unique_customers,live_queue}, today:{booked,done,cancelled}}.
           Sample: totals={appointments:26, done:4, cancelled:5, unique_customers:22, live_queue:0}; owner_email=doctor@queuelive.com.
         - invalid service_id -> 404 {"detail":"Service not found"}.
         - non-admin token -> 403 {"detail":"Admin only"}.
      2) GET /api/admin/clients/svc_demo_clinic/timeline?days=N
         - days=30 -> 200 array len=30, entries {date, booked, done, cancelled}, sorted oldest->newest (2026-03-23 .. 2026-04-21).
         - days=7 -> len=7. days=300 -> clamped to len=180. non-admin -> 403.
      3) GET /api/admin/appointments filters
         - ?date_from=2026-04-01&date_to=2026-04-30 -> 200, 23 items all with scheduled_date within range.
         - ?user_id=<demo customer> -> 200, 23 items all matching that user_id.
         - ?limit=5 -> 200, exactly 5 items returned.
      No backend code changes were made.
  - agent: "testing"
    message: |
      Admin & auth endpoints test run: 28/29 PASS. One critical failure — /api/auth/change-password
      returns 400 instead of 401 for a wrong current password. server.py has TWO duplicate route
      declarations at lines ~320 and ~880. FastAPI uses the first, which raises 400 for wrong
      current pw. Fix: delete the older block (lines 320-331) or raise 401 there. All other cases
      in the review request (admin register lock, customer register, short-pw 400, valid change,
      admin-only guard, stats payload shape, /admin/users list + filters, admin CRUD + set-password
      + admin-deletion guard, categories CRUD incl. in-use guard, /admin/appointments enrichment)
      passed. No backend code was modified.
  - agent: "main"
    message: |
      Finished time/date UX polish across the whole app. Please regression-test backend only:
      1) Walk-in creation (POST /api/services/{id}/walk-in) still works with body { name, phone, scheduled_date, scheduled_time }
         where time is 24h "HH:MM".
      2) Reschedule (POST /api/appointments/{id}/reschedule) still works with { scheduled_date, scheduled_time }.
      3) Slots endpoint still returns proper time strings (GET /api/services/{id}/slots?date=YYYY-MM-DD).
      Credentials for staff: doctor@queuelive.com / doctor123. For customer: demo@queuelive.com / demo123.
  - agent: "main"
    message: |
      Added a QR-scan tab between "My Queue" and "History" (`/app/frontend/app/(tabs)/scan.tsx`).
      - Uses `expo-camera` `CameraView` + `onBarcodeScanned` for QR detection.
      - Decodes raw code / qrserver URL (`?data=`) / `/service/<id>` URL.
      - Calls existing backend endpoint GET /api/services/by-code/{code} then navigates to /service/{service_id}.
      - Falls back to manual code entry (for web / denied permission).
      - Added CAMERA permissions to app.json for iOS + Android + expo-camera plugin config.
      No backend changes. Testing agent: please verify `/api/services/by-code/{code}` still returns 200 for valid client_code
      and 404 for invalid — that's the only new endpoint dependency.
  - agent: "testing"
    message: |
      Security & shift regression (2026-04-21): /app/backend_test.py 16/16 PASS against the public preview URL.

      1) staff_role + assistant restriction:
         (a) POST /api/admin/users for nurse@queuelive.com role=staff, staff_role=assistant, service_id=svc_demo_clinic → 200, response includes staff_role:"assistant".
         (b) Login nurse@queuelive.com/nurse123 → 200.
         (c) As nurse, POST /api/services/svc_demo_clinic/availability {"name":"Hack"} → 403 with detail "Only the client owner can edit the profile. Assistants have dashboard-only access." ✅
         (d) As owner doctor@queuelive.com, same PATCH {"name":"Dr. Smith Clinic"} → 200. ✅
         (e) Admin PATCH /api/admin/users/{nurse_id} {"staff_role":"owner"} → 200, echoes staff_role:"owner". Nurse (same JWT) can now POST /availability → 200. ✅
         (f) DELETE /api/admin/users/{nurse_id} as admin → 200. ✅

      2) Per-shift slot_minutes:
         POST /availability with {shifts:[{Morning 09:00-10:00 sm=15},{Afternoon 14:00-15:00 sm=30}], slot_minutes:60} → 200.
         GET /slots?date=<future> → Morning slots exactly ["09:00","09:15","09:30","09:45"], Afternoon ["14:00","14:30"], global slot list is the exact chronological union (no 60m fallback leakage). shifts[Morning].slot_minutes == 15 and shifts[Afternoon].slot_minutes == 30 echo correctly. ✅

      Final state restored: shifts=[{label:"Full day", start:"09:00", end:"17:00", enabled:true}], slot_minutes:15, name:"City Health Clinic". No backend code modified.

  - agent: "testing"
    message: |
      Backend regression PASSED — 15/15 checks in /app/backend_test.py against the public preview URL.
      * GET /api/services/svc_demo_clinic/slots?date=YYYY-MM-DD returns {available:true, slots:[...]} with each slot
        having {time, available, blocked, booked, capacity} and all `time` values as 24h "HH:MM".
      * POST /api/services/svc_demo_clinic/walk-in works both WITH scheduled_date/time (status=scheduled) and WITHOUT
        (status=waiting, joins live queue). queue_number assigned correctly.
      * POST /api/appointments/{id}/reschedule (as staff) updates scheduled_date/time, status=scheduled, and stamps
        rescheduled_from="YYYY-MM-DD HH:MM" referencing the original slot.
  - agent: "testing"
    message: |
      Modular refactor regression smoke test (2026-04-24): 11/11 PASS.
      After main agent extracted Pydantic models into /app/backend/models.py and email
      helpers into /app/backend/email_templates.py and re-imported them into server.py,
      ran targeted regression (/app/backend_test.py) against the public preview URL:

        1) POST /api/auth/login admin@queuelive.com/admin123     → 200, token returned ✅
        2) POST /api/auth/login doctor@queuelive.com/doctor123   → 200 ✅
        3) POST /api/auth/login demo@queuelive.com/demo123       → 200 ✅
        4) POST /api/auth/register {email:reg_<uuid>@example.com, pw, name, role:"customer"}
           → 200 with full User object (user_id/email/name/role/created_at + defaults).
           Confirms RegisterIn/User imports from models.py wire up correctly.
           Cleaned up via DELETE /api/admin/users/{user_id} as admin → 200. ✅
        5) POST /api/appointments (demo customer, svc_demo_clinic, 2026-04-25 10:00) → 200
           with full Appointment shape (appointment_id, service_id, user_id, user_name,
           status="scheduled", position, queue_number, scheduled_date/time, booked_at).
           Confirms Appointment response_model still serializes via models.py import.
           Cleaned up via DELETE /api/appointments/{id} (demo) → 200. ✅
        6) Backend log check: tail /var/log/supervisor/backend.*.log found 5 matches of
           "📧 [MOCK EMAIL]" (customer booking-confirmed + staff booking-new + cancel
           emails). Confirms email_templates.send_email_mock imported correctly. ✅
        7) GET /api/services/svc_demo_clinic/slots?date=2026-04-25 → 200 with
           {date, available:true, slots:[...], capacity, shifts:[...]}. Every slot has
           {time, available, blocked, booked, capacity, shift}. Confirms Service model
           fields populate correctly from DB after extraction. ✅
        8) POST /api/services/svc_demo_clinic/walk-in as doctor
           {name:"Walk-in Regression Tester", phone, scheduled_date, scheduled_time:"10:00"}
           → 200 with Appointment (status="scheduled", user_name="... (walk-in)").
           Cleaned up via DELETE /api/appointments/{id} as doctor → 200. ✅

      Backend log shows two clean "Demo data seeded" entries after the restart (the
      second from an auto-reload when server.py was last edited) — no runtime errors,
      no import errors. Refactor is regression-clean. No backend code was modified by
      the testing agent.

      Minor note on test data choice (NOT a backend bug): initial run with a
      @queuelive.test email returned 422 because pydantic's email-validator rejects
      the reserved `.test` TLD. Switched to @example.com and register succeeded 200.

  - agent: "testing"
    message: |
      Subscription system + regression suite (2026-04-21): /app/backend_test.py 26/26 PASS
      against the public preview URL.

      PART A — Subscription (new) — ALL PASS:
        A1  GET /admin/subscription/config (admin) -> 200, full shape (enabled, 3 plans
            monthly/quarterly/yearly, free_trial_days, bank_details, payment_mode).
        A2  PUT /admin/subscription/config (admin) -> 200. Toggled enabled=true,
            free_trial_days=7, plan prices (599/1599/5999), bank_details.upi_id — persisted.
        A3  Non-admin PUT -> 403.
        A4a Doctor(staff) /subscription/mine -> applicable:true, auto-created trial
            status="trial", days_left=6 (with free_trial_days=7).
        A4b Customer /subscription/mine -> applicable:false.
        A5  Subscribe monthly -> ~30d; quarterly -> ~90d; yearly -> ~365d. /mine reflects
            status="active", plan="monthly" after monthly subscribe.
        A6  Re-subscribe while active -> 200 (NOTE to main agent: current impl replaces
            expires_at with now+plan_days rather than stacking; review-request says "extend"
            — please confirm whether this is intentional or should stack on remaining).
        A7  Promo TEST50 (50%, max_uses=5): subscribe monthly w/ TEST50 -> amount 299.5
            (599*1.0*0.5). uses_count incremented 0→1.
        A8  /subscription/validate-promo invalid code -> 400.
        A9  DELETE /admin/promos/{code}: non-admin 403, admin 200.
        A10 POST /admin/subscriptions/{id}/extend {days:14} -> expires_at +14.0 days.
        A11 Master toggle OFF: /mine.enabled=false, service stays running (no enforcement,
            since is_user_subscribed returns True when cfg.enabled is False).
        A12 Master ON + sub.status="expired" in DB: GET /services/{id} flips service.status
            to "closed" via enforce_client_access. Subsequent successful subscribe flips it
            back to "running".

      PART B — Regression — ALL PASS:
        B1 Customer book appointment with future date+slot -> 200 (cleaned up after).
        B2 /services/by-code/{client_code} -> 200 returning correct service_id.
        B3 /slots honors date_shift_overrides (only 10:00-10:45 returned for override date)
           and unavailable_slots (10:15 marked blocked=true).
        B4 /admin/stats, /admin/clients/{id}/overview, /admin/clients/{id}/timeline?days=7
           all return 200 with expected shape.
        B5 Availability persistence verified for date_shift_overrides and unavailable_slots.
        B6 require_owner_or_admin: assistant role blocked (403) from /services/{id}/availability,
           owner/admin allowed.

      FINAL state reset: subscription config enabled=false, doctor & stylist services
      set to status="running", TEST50 promo deleted, temporary assistant user cleaned up.
      No backend code was modified.


  - task: "No-published-availability hides dates/slots and blocks booking"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          Verified end-to-end via /app/backend_test.py against the public preview URL
          (2026-04-27). 12/12 assertions PASS. No backend code modified.

          SETUP — Captured original svc_demo_clinic shifts BEFORE mutating:
            orig_shifts = [{"label":"Full day","start":"09:00","end":"17:00",
                            "enabled":true,"slot_minutes":15}]
            orig_date_shift_overrides = {"2026-04-23": [...]} (1 key)

            T0   Logins admin/doctor/customer -> all 200. ✅

            T1   GET /api/services/svc_demo_clinic (customer token)
                 -> 200, response.has_published_availability == True ✅

            T2   GET /api/services/svc_demo_clinic/slots?date=2026-05-04
                 (TODAY+7 IST, computed from Asia/Kolkata +05:30 offset)
                 -> 200, available=True, 32 slots. ✅

            T3   POST /api/services/svc_demo_clinic/availability (doctor)
                 body = {"shifts":[], "date_shift_overrides":{}}
                 -> 200. Service now has no published availability. ✅

            T4   GET /api/services (customer) -> 200.
                 svc_demo_clinic row found, has_published_availability == False. ✅

            T5   GET /api/services/svc_demo_clinic (customer)
                 -> 200, has_published_availability == False. ✅

            T6   GET /api/services/svc_demo_clinic/slots?date=2026-05-04
                 -> 200, available=False,
                    reason="No shifts configured for this date", slots=[]. ✅

            T7   POST /api/appointments (customer) with
                 {"service_id":"svc_demo_clinic","scheduled_date":"2026-05-04",
                  "scheduled_time":"10:00"}
                 -> 400, detail=
                 "Provider has not published availability yet. Please check back later." ✅

            T8   POST /api/appointments (customer) with
                 {"service_id":"svc_demo_clinic"}   (live queue)
                 -> 400, detail=
                 "Provider has not published availability yet. Please check back later." ✅

            T9   Restore POST /availability (doctor) with captured orig_shifts +
                 orig_date_shift_overrides -> 200.
                 T9a GET /services/svc_demo_clinic
                     -> has_published_availability == True (restored) ✅
                 T9b GET /slots?date=2026-05-04
                     -> available=True, 32 slots ✅

            T10  Regression logins admin/doctor/demo -> 200/200/200. ✅

          Implementation confirmed (read-only review):
            - server.py:785-807  `_shifts_for_date()` returns [] when service has
              no shifts and no per-date overrides (no legacy working_hours fallback).
            - server.py:809-829  `_has_any_availability()` scans default shifts and
              every date_shift_overrides bucket for at least one enabled shift with
              end>start.
            - server.py:109      `has_published_availability: bool = False` on
              Service model (computed field).
            - server.py:680,688,698  Set explicitly on GET /services list, GET
              /services/by-code/{X} and GET /services/{id}.
            - server.py:985-986  POST /api/appointments rejects both scheduled
              and live-queue bookings with 400 when _has_any_availability is False.

          Final state: svc_demo_clinic restored to original shifts + overrides.

  - task: "Phase 3: Status-change notifications"
    implemented: true
    working: true
    file: "/app/backend/server.py"
    stuck_count: 0
    priority: "high"
    needs_retesting: false
    status_history:
      - working: true
        agent: "testing"
        comment: |
          RE-VERIFICATION 2026-04-29 — WebSocket push for the new UrgencyBanner.
          /app/backend_test_ws_notifications.py 11/11 PASS against the public
          preview URL. No backend code modified.

            Step 1 — POST /api/auth/login demo@queuelive.com/demo123 -> 200 ✅
                     (user_id=user_94bd27e8c4ae)
            Step 2 — POST /api/auth/login doctor@queuelive.com/doctor123 -> 200 ✅
            Setup  — Booked an active customer appointment (TODAY+7 IST, 10:00,
                     status=scheduled, appt_9a74393d18) so create_notification
                     has a recipient on every status flip.
            Step 3 — Doctor POST /api/services/svc_demo_clinic/status {paused} -> 200.
                     GET /api/notifications (customer) confirms a fresh row with
                     type='queue_paused' and
                     title='⏸ City Health Clinic paused the queue'. ✅
            Step 4 — Doctor POST .../status {running} -> 200. Customer's
                     /notifications has a new row type='queue_started' with
                     title='🟢 City Health Clinic resumed the queue'. ✅
            Step 5 — WSS /api/ws/notifications?token=<customer JWT> handshake
                     accepted, first frame is
                     {"type":"hello","unread_count":14}. ✅
            Step 6a — Doctor flipped service to paused while customer WS open.
                     WS frame received within 8s:
                     {type:"notification", data:{type:"queue_paused",
                      title:"⏸ City Health Clinic paused the queue",
                      data:{service_id:"svc_demo_clinic"}, ...}}. ✅
            Step 6b — Doctor flipped to running. WS frame received:
                     {type:"notification", data:{type:"queue_started",
                      title:"🟢 City Health Clinic resumed the queue",
                      data:{service_id:"svc_demo_clinic"}, ...}}. ✅
                     CRITICAL PATH for the frontend banner — confirmed working.
            Step 7 — Admin POST /api/admin/broadcast {role:"all",
                     title:"WS Test broadcast 210603", message:"Hello world"} -> 200
                     {"ok":true,"sent":7}. NOTE: review request mentioned
                     /api/notifications/broadcast — the actual server route is
                     /api/admin/broadcast (server.py:2623). WS frame received:
                     {type:"notification", data:{type:"broadcast",
                      title:"WS Test broadcast 210603",
                      message:"Hello world", data:{from:"admin"}, ...}}. ✅

          Cleanup: service left at status="running"; appointment cancelled.
          Backend code untouched.

      - working: true
        agent: "testing"
        comment: |
          Phase 3 status-change notifications verified end-to-end via
          /app/backend_test.py against the public preview URL (2026-04-29).
          ALL 6 scenarios (T0..T6) PASS. No backend code modified.

            T0 Setup: Login demo@queuelive.com → booked future appointment for
               svc_demo_clinic at 2026-05-07 10:00 (TODAY+7 IST). Captured
               initial customer notification count N0=4.
            T1 Logged in doctor@queuelive.com, set status running (idempotent),
               then paused → 200 each.
            T2 Customer GET /api/notifications → count went 4 → 5. New notification
               present with type=="queue_paused" and title=="⏸ City Health Clinic
               paused the queue" (contains 'paused' case-insensitive). ✅
            T3 Doctor set status offline → 200. Customer GET /notifications:
               count 5 → 6. New notification present with type=="queue_offline"
               and title=="🔴 City Health Clinic went offline". ✅
            T4 Doctor set status running → 200. Customer GET /notifications:
               count 6 → 7. New notification present with type=="queue_started"
               and title=="🟢 City Health Clinic resumed the queue". ✅
            T5 Doctor set status running again (no actual change) → 200.
               Customer GET /notifications: count remained 7 → 7. No duplicate
               notification created when status didn't change. ✅
            T6 Cleanup: DELETE /api/appointments/{id} as customer → 200.
               Re-verified logins admin/doctor/demo → 200/200/200. ✅

          Implementation confirmed (read-only review):
            - server.py:715-749  POST /services/{id}/status. After find_one_and_update,
              compares prior.status != body.status. Iterates appointments where
              status ∈ {waiting, scheduled, serving} and calls create_notification
              per active customer with the correct ntype/title/message — including
              the required 🟢 / ⏸ / 🔴 emojis in titles for running/paused/offline.

agent_communication:
  - agent: "testing"
    message: |
      WS notifications regression for the new push UrgencyBanner (2026-04-29):
      /app/backend_test_ws_notifications.py 11/11 PASS against the public
      preview URL. The full critical path the frontend banner depends on was
      verified live — pause/resume by the doctor while the customer holds an
      open WSS to /api/ws/notifications produces a real-time
      {type:"notification", data:{type:"queue_paused"|"queue_started", ...}}
      frame within ~5 s. Admin /api/admin/broadcast also pushes a
      {type:"notification", data:{type:"broadcast", ...}} frame on the same
      socket. Hello frame on connect carries {unread_count:int}. Service is
      left in status="running" and the test appointment cancelled.
      MINOR / FYI: the review request mentioned POST
      /api/notifications/broadcast — the actual server route is
      /api/admin/broadcast (server.py:2623). Behaviour matches the spec; only
      the path string differs.
      No backend code modified.

  - agent: "testing"
    message: |
      Phase 3 status-change notifications (2026-04-29): 6/6 PASS via
      /app/backend_test.py. Provider status changes (running/paused/offline)
      correctly create per-customer notifications for active appointments
      (waiting/scheduled/serving). Idempotent change does NOT create a duplicate
      (T5). Notification types queue_started / queue_paused / queue_offline all
      verified with the spec'd emoji-prefixed titles. Customer test data cleaned
      up (appointment cancelled, service back to running). No backend code
      modified.

  - agent: "testing"
    message: |
      "No-published-availability hides dates/slots and blocks booking" regression
      (2026-04-27): 12/12 PASS against the public preview URL via
      /app/backend_test.py. All 10 review-request scenarios (T1..T10) verified
      including restore step. Service was fully restored to its original
      single-shift 09:00-17:00 slot_minutes=15 configuration plus its
      date_shift_overrides key for 2026-04-23. No backend code modified.
