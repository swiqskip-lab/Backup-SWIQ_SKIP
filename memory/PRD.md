# QueueLive - Product Requirements

## Purpose
A live appointment tracking mobile app showing users their real-time position in any service queue (clinics, salons, generic services) with auto-adjusted wait-time estimates.

## Core Features
1. **Live queue position** — "You are #4" hero screen, updates in real time via WebSockets
2. **Real-time delay updates** — service status (running / paused / closed) pushed instantly to all subscribers
3. **Doctor/service running status** — staff can flip their service status at any time
4. **Estimated waiting time** — auto-computed from position × avg_minutes_per_person, re-sent on every queue change
5. **Provider code (unique per service)** — short code (e.g. `CLNEBA7`). Customers enter code on Discover for instant booking. Service detail shows code + QR + copy.
6. **Manual queue management (walk-ins)** — staff "Add walk-in" modal (name + phone). Walk-ins count in the live queue.
7. **Patient contact info** — phone stored on every appointment; staff dashboard shows phone per waiting row with tap-to-call icon
8. **Full user profiles** — name, email, phone, address, photo (base64). Edit via `/edit-profile` screen with image picker.
9. **30-day calendar + time slots** — service detail has horizontal 30-day picker → slots grid (generated from working_hours_start/end, slot_minutes, slot_capacity) → scheduled appointments booked for future dates
10. **Staff availability controls** — staff dashboard has AVAILABILITY row; tap to toggle any day off. Unavailable dates appear struck-through on the customer calendar and block booking.

## Key Endpoints (iter-3)
- PUT /api/auth/me — update name/phone/address/photo
- POST /api/services/{id}/availability — staff: set unavailable_dates / working_hours / slot_minutes / slot_capacity
- GET /api/services/{id}/slots?date=YYYY-MM-DD — available slots for a date
- POST /api/appointments with scheduled_date/scheduled_time/phone — schedule for a future slot

## Roles
- **Customer** — browse services, join a queue, view live position, cancel
- **Staff** — manage a service: call next, complete, skip, change status
- **Admin** — full access; can switch between any service in the staff dashboard; can create new services via POST /api/services

## Tech
- Frontend: Expo SDK 54 + Expo Router + React Native
- Backend: FastAPI + Motor (MongoDB) + WebSockets
- Auth: JWT email/password (AsyncStorage)
- Realtime: WebSocket pub/sub per service_id (`/api/ws/queue/{service_id}`)

## Key Endpoints
- POST /api/auth/register, POST /api/auth/login, GET /api/auth/me
- GET /api/services[?category=clinic|salon|generic]
- GET /api/services/{id}
- GET /api/services/{id}/queue — current snapshot
- POST /api/services/{id}/status — staff, toggle running|paused|closed
- POST /api/services/{id}/call-next — staff
- POST /api/services/{id}/complete/{appt_id}, /skip/{appt_id} — staff
- POST /api/appointments — book (customer joins queue)
- GET /api/appointments/mine, GET /api/appointments/active
- DELETE /api/appointments/{id}
- WS /api/ws/queue/{service_id}

## Seed data
Auto-seeded on startup: 5 demo services + 4 demo users (admin, doctor, stylist, customer).

## Business enhancement
The sequential token/queue number system enables automatic **no-show recovery**: when staff "skip", the service keeps running without waiting — improving throughput and revenue per hour for clinics/salons.
