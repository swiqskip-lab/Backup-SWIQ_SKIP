# QueueLive - Product Requirements

## Purpose
A live appointment tracking mobile app showing users their real-time position in any service queue (clinics, salons, generic services) with auto-adjusted wait-time estimates.

## Core Features
1. **Live queue position** — "You are #4" hero screen, updates in real time via WebSockets
2. **Real-time delay updates** — service status (running / paused / closed) pushed instantly to all subscribers
3. **Doctor/service running status** — staff can flip their service status at any time
4. **Estimated waiting time** — auto-computed from position × avg_minutes_per_person, re-sent on every queue change
5. **Provider code (unique per service)** — short human-readable code (e.g. `CLNEBA7`, `SLNE024`). Customers can enter the code on Discover → instant navigate → book. Service detail shows code + QR + copy-to-clipboard.
6. **Manual queue management (walk-ins)** — staff can add walk-in customers (not using the app) via an "Add walk-in" modal. Walk-ins count in the live queue so every other customer's position/ETA auto-updates.

## Key Endpoints (new in iter-2)
- GET /api/services/by-code/{code} — lookup by client_code
- POST /api/services/{id}/walk-in — staff-only, body {name}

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
