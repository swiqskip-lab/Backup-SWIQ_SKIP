# QueueLive - Product Requirements

## Purpose
Live appointment tracking mobile app for customers and service providers (clinic/salon/generic). Customers see live position/ETA; staff manage queue + bookings + availability — all in ONE app with role-based UI (customer / staff / admin).

## Core Features
1. **Live queue position** — "You are #4" hero screen, WebSockets for real-time
2. **Real-time delay updates** — service status (running/paused/closed) pushed instantly
3. **Doctor/service running status** — staff toggles any time
4. **Estimated waiting time** — auto from position × avg_minutes_per_person
5. **Provider code** — short shareable code (e.g. `CLNEBA7`) + QR + copy-to-clipboard; customer "Enter code" quick book
6. **Manual walk-ins** — staff add walk-in (name + phone) → live token
7. **Patient contact** — user_phone on every appointment; staff tap-to-call icon
8. **Profiles** — name, phone, address, photo (base64) for every account; `/edit-profile` screen with image picker
9. **30-day calendar + time slots** — generated from working_hours + slot_minutes; customer picks date → slot → schedules appt
10. **Staff availability** — whole-day off (long-press) + slot-level block (tap date → slot editor modal)
11. **Multi-appointment tracking** — customer My Queue shows ALL active appts (live + scheduled) with live WS per-service
12. **Cancel with reason** — both customer and staff can cancel; reason stored; cancelled_by tracked
13. **Reschedule** — staff (or owner) picks new date+time from appt-detail modal; previous slot recorded as `rescheduled_from`
14. **Bookings-by-date dashboard** — staff sees all appointments for any date (14-day horizontal picker); tap row → user profile modal

## Roles
- **Customer** — browse, book (live or scheduled), track multiple appts, cancel with reason, edit profile
- **Staff** — all customer features + Staff Dashboard (status/call-next/skip/complete/walk-in/availability/bookings/reschedule/cancel/share-code/tap-to-call)
- **Admin** — staff + switch between services via top pills; can POST /api/services

## Tech
- Frontend: Expo SDK 54, expo-router, React Native, WebSockets client
- Backend: FastAPI + Motor (MongoDB) + WebSockets
- Auth: JWT email/password (AsyncStorage)
- Image capture: expo-image-picker (base64)
- Clipboard: expo-clipboard

## Key Endpoints
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PUT /api/auth/me`
- `GET /api/services[?category=]`, `GET /api/services/{id}`, `GET /api/services/by-code/{code}`
- `GET /api/services/{id}/queue`, `GET /api/services/{id}/slots?date=`
- `POST /api/services/{id}/status`, `POST /api/services/{id}/call-next`, `POST /api/services/{id}/walk-in`
- `POST /api/services/{id}/availability` — working_hours, slot_minutes, unavailable_dates, unavailable_slots
- `POST /api/services/{id}/complete/{appt_id}`, `POST /api/services/{id}/skip/{appt_id}`
- `POST /api/appointments` — optional scheduled_date/scheduled_time/phone
- `GET /api/appointments/mine`, `GET /api/appointments/active`
- `GET /api/appointments/by-date?service_id=&date=` (staff)
- `POST /api/appointments/{id}/cancel` body {reason}
- `POST /api/appointments/{id}/reschedule` body {scheduled_date, scheduled_time}
- `GET /api/users/{user_id}` (staff — view patient profile)
- `WS /api/ws/queue/{service_id}` — live broadcast

## Business value
Automatic no-show recovery (skip), provider code QR sharing (viral growth), walk-in + app-booking hybrid (matches real clinic/salon flow), cancel-with-reason + reschedule (reduces revenue loss from no-shows).

## Test status
Iter 1: 23/23 backend ✅ · Iter 2: 9/9 ✅ · Iter 3: 10/10 ✅ · Iter 4: 14/14 ✅ · Frontend flows: all verified via Playwright.
