from fastapi import FastAPI, APIRouter, HTTPException, Depends, WebSocket, WebSocketDisconnect, status
from fastapi.security import OAuth2PasswordBearer
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional, Dict, Set
import uuid
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from jose import jwt, JWTError
from passlib.context import CryptContext
import asyncio
import json

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

JWT_SECRET = os.environ.get('JWT_SECRET', 'queuelive-secret-key-change-in-prod')
JWT_ALGO = 'HS256'
JWT_EXPIRE_DAYS = 7

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)

app = FastAPI(title="QueueLive API")
api_router = APIRouter(prefix="/api")

# ============ MODELS ============
class User(BaseModel):
    user_id: str
    email: str
    name: str
    role: str  # customer | staff | admin
    service_id: Optional[str] = None  # for staff: which service they manage
    # Permission tier inside a client: 'owner' (can edit profile / shifts) or 'assistant' (dashboard only)
    staff_role: str = "owner"
    phone: Optional[str] = ""
    address: Optional[str] = ""
    photo: Optional[str] = ""  # base64 data URL or URL
    created_at: datetime

class RegisterIn(BaseModel):
    email: EmailStr
    password: str
    name: str
    role: str = "customer"  # customer | staff | admin
    service_id: Optional[str] = None
    phone: str = ""

class ProfileUpdateIn(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    photo: Optional[str] = None

class PasswordChangeIn(BaseModel):
    current_password: str
    new_password: str

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: User

class Shift(BaseModel):
    label: str = "Shift"
    start: str = "09:00"
    end: str = "12:00"
    enabled: bool = True
    slot_minutes: Optional[int] = None  # Per-shift override (falls back to service.slot_minutes)

class Service(BaseModel):
    service_id: str
    name: str
    category: str  # clinic | salon | generic
    provider_name: str
    provider_email: str = ""
    description: str
    image_url: str
    gallery: List[str] = Field(default_factory=list)  # extra images / video URLs or base64
    avg_minutes_per_person: int = 15
    status: str = "running"
    location: str = ""
    map_url: str = ""  # Google Maps URL or place query
    client_code: str = ""
    working_hours_start: str = "09:00"
    working_hours_end: str = "18:00"
    slot_minutes: int = 15
    slot_capacity: int = 1
    # NEW: 4-shift daily schedule. Empty = fall back to working_hours_start/end (single window).
    shifts: List[Shift] = Field(default_factory=list)
    # Per-date shift overrides: { "YYYY-MM-DD": [shift, ...] }
    date_shift_overrides: Dict[str, List[Shift]] = Field(default_factory=dict)
    unavailable_dates: List[str] = Field(default_factory=list)
    unavailable_slots: Dict[str, List[str]] = Field(default_factory=dict)
    timezone: Optional[str] = "Asia/Kolkata"
    has_published_availability: bool = False  # computed: True iff any enabled shift exists
    created_at: datetime

class AvailabilityUpdateIn(BaseModel):
    working_hours_start: Optional[str] = None
    working_hours_end: Optional[str] = None
    slot_minutes: Optional[int] = None
    slot_capacity: Optional[int] = None
    shifts: Optional[List[Shift]] = None
    date_shift_overrides: Optional[Dict[str, List[Shift]]] = None
    unavailable_dates: Optional[List[str]] = None
    unavailable_slots: Optional[Dict[str, List[str]]] = None
    provider_email: Optional[str] = None
    map_url: Optional[str] = None
    gallery: Optional[List[str]] = None
    description: Optional[str] = None
    category: Optional[str] = None
    name: Optional[str] = None
    provider_name: Optional[str] = None
    location: Optional[str] = None

class ServiceCreate(BaseModel):
    name: str
    category: str
    provider_name: str
    description: str = ""
    image_url: str = ""
    avg_minutes_per_person: int = 15
    location: str = ""

class Appointment(BaseModel):
    appointment_id: str
    service_id: str
    user_id: str
    user_name: str
    user_phone: str = ""
    status: str  # waiting | serving | done | cancelled | skipped | scheduled | rescheduled
    position: int  # queue position (1-based, 0 if done/cancel)
    queue_number: int  # token number (sequential overall)
    scheduled_date: Optional[str] = None  # "2026-05-10"
    scheduled_time: Optional[str] = None  # "10:30"
    cancellation_reason: str = ""
    cancelled_by: str = ""  # "customer" | "staff"
    rescheduled_from: Optional[str] = None  # "2026-05-10 10:30"
    booked_at: datetime
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None

class BookIn(BaseModel):
    service_id: str
    scheduled_date: Optional[str] = None  # "YYYY-MM-DD" - optional future booking
    scheduled_time: Optional[str] = None  # "HH:MM"
    phone: str = ""

class WalkInIn(BaseModel):
    name: str
    phone: str = ""
    scheduled_date: Optional[str] = None  # "YYYY-MM-DD"
    scheduled_time: Optional[str] = None  # "HH:MM"

class CancelIn(BaseModel):
    reason: str = ""

class RescheduleIn(BaseModel):
    scheduled_date: str
    scheduled_time: str

def gen_client_code(category: str) -> str:
    prefix = {"clinic": "CLN", "salon": "SLN", "generic": "SRV"}.get(category, "SRV")
    return f"{prefix}{uuid.uuid4().hex[:4].upper()}"

class StatusUpdateIn(BaseModel):
    status: str  # running | paused | closed

# ============ AUTH UTILS ============
def hash_password(p: str) -> str:
    return pwd_context.hash(p)

def verify_password(p: str, h: str) -> bool:
    return pwd_context.verify(p, h)

def create_token(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "exp": datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRE_DAYS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)

async def get_current_user(token: Optional[str] = Depends(oauth2_scheme)) -> User:
    if not token:
        raise HTTPException(401, "Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(401, "Invalid token")
    except JWTError:
        raise HTTPException(401, "Invalid token")
    doc = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password": 0})
    if not doc:
        raise HTTPException(401, "User not found")
    return User(**doc)

async def require_staff(user: User = Depends(get_current_user)) -> User:
    if user.role not in ("staff", "admin"):
        raise HTTPException(403, "Staff only")
    return user

async def require_owner_or_admin(user: User = Depends(get_current_user)) -> User:
    """Only a client 'owner' (or admin) may change the service profile / shifts / availability.
    Client 'assistants' get dashboard access but may NOT edit the profile."""
    if user.role == "admin":
        return user
    if user.role == "staff" and (user.staff_role or "owner") == "owner":
        return user
    raise HTTPException(403, "Only the client owner can edit the profile. Assistants have dashboard-only access.")

async def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Admin only")
    return user

async def require_owner_only(user: User = Depends(get_current_user)) -> User:
    """Strict: ONLY the doctor/owner (or admin on their behalf). Rejects assistants."""
    if user.role == "admin":
        return user
    if user.role == "staff" and (user.staff_role or "owner") == "owner":
        return user
    raise HTTPException(403, "Doctor-only · assistant accounts are view-only")


# ============ NOTIFICATIONS ============
class UserWSManager:
    """Per-user WebSocket channel for live notifications."""
    def __init__(self):
        self.active: Dict[str, Set[WebSocket]] = {}
        self.lock = asyncio.Lock()

    async def connect(self, user_id: str, ws: WebSocket):
        await ws.accept()
        async with self.lock:
            self.active.setdefault(user_id, set()).add(ws)

    async def disconnect(self, user_id: str, ws: WebSocket):
        async with self.lock:
            if user_id in self.active:
                self.active[user_id].discard(ws)
                if not self.active[user_id]:
                    del self.active[user_id]

    async def push(self, user_id: str, payload: dict):
        conns = list(self.active.get(user_id, []))
        for ws in conns:
            try:
                await ws.send_text(json.dumps(payload, default=str))
            except Exception:
                pass

user_ws = UserWSManager()

async def create_notification(user_id: str, ntype: str, title: str, message: str, data: Optional[Dict] = None) -> Dict:
    if not user_id or str(user_id).startswith("walkin_"):
        return {}
    doc = {
        "notification_id": f"ntf_{uuid.uuid4().hex[:10]}",
        "user_id": user_id,
        "type": ntype,
        "title": title,
        "message": message,
        "data": data or {},
        "read": False,
        "created_at": datetime.now(timezone.utc),
    }
    await db.notifications.insert_one(doc.copy())
    doc.pop("_id", None)
    await user_ws.push(user_id, {"type": "notification", "data": doc})
    return doc

# ============ MOCK EMAIL (extracted to email_templates.py) ============
from email_templates import (  # noqa: E402
    send_email_mock, to_12h,
    email_for_booking_customer, email_for_booking_staff,
    email_for_cancel, email_for_reschedule,
)

async def notify_and_email(user_id: str, email: str, ntype: str, title: str, message: str,
                            email_subject: Optional[str] = None, email_body: Optional[str] = None,
                            data: Optional[Dict] = None) -> None:
    """Fires in-app notification + mock email in one call. Silent-fails on exceptions."""
    try:
        await create_notification(user_id, ntype, title, message, data)
    except Exception as e:
        logger.warning(f"notify err: {e}")
    if email_subject and email_body:
        send_email_mock(email, email_subject, email_body)


# ============ WEBSOCKET MANAGER ============
class ConnectionManager:
    def __init__(self):
        # service_id -> set of websockets
        self.active: Dict[str, Set[WebSocket]] = {}
        self.lock = asyncio.Lock()

    async def connect(self, service_id: str, ws: WebSocket):
        await ws.accept()
        async with self.lock:
            self.active.setdefault(service_id, set()).add(ws)

    async def disconnect(self, service_id: str, ws: WebSocket):
        async with self.lock:
            if service_id in self.active:
                self.active[service_id].discard(ws)
                if not self.active[service_id]:
                    del self.active[service_id]

    async def broadcast(self, service_id: str, payload: dict):
        conns = list(self.active.get(service_id, []))
        for ws in conns:
            try:
                await ws.send_text(json.dumps(payload, default=str))
            except Exception:
                pass

manager = ConnectionManager()

# ============ QUEUE HELPERS ============
async def _auto_promote_scheduled(service_id: str, service: Dict) -> None:
    """Promote any `scheduled` appointment whose slot time has arrived (in the
    service's local tz) to `waiting`, so it joins the live queue and the
    staff dashboard surfaces it. Called on every snapshot/broadcast — keeps
    the queue auto-starting without a separate cron."""
    try:
        tz = _service_tz(service)
        now_local = datetime.now(timezone.utc).astimezone(tz)
        cursor = db.appointments.find(
            {"service_id": service_id, "status": "scheduled"},
            {"_id": 0, "appointment_id": 1, "scheduled_date": 1, "scheduled_time": 1},
        )
        promoted: List[str] = []
        async for ap in cursor:
            sd = ap.get("scheduled_date")
            st = ap.get("scheduled_time")
            if not sd or not st:
                continue
            try:
                slot_dt = datetime.fromisoformat(f"{sd}T{st}:00").replace(tzinfo=tz)
            except Exception:
                continue
            if slot_dt <= now_local:
                promoted.append(ap["appointment_id"])
        if promoted:
            await db.appointments.update_many(
                {"appointment_id": {"$in": promoted}},
                {"$set": {"status": "waiting"}},
            )
    except Exception as e:
        logger.warning(f"auto-promote err: {e}")

async def build_queue_snapshot(service_id: str) -> dict:
    service = await db.services.find_one({"service_id": service_id}, {"_id": 0})
    if not service:
        return {"service_id": service_id, "error": "not found"}
    # Auto-promote scheduled→waiting when slot time has arrived
    await _auto_promote_scheduled(service_id, service)
    # waiting appointments sorted by booked_at
    waiting_cursor = db.appointments.find(
        {"service_id": service_id, "status": {"$in": ["waiting", "serving"]}},
        {"_id": 0}
    ).sort("booked_at", 1)
    waiting = await waiting_cursor.to_list(1000)
    # assign positions: serving = 0, waiting = 1..n
    queue = []
    pos = 1
    for appt in waiting:
        if appt["status"] == "serving":
            appt["position"] = 0
        else:
            appt["position"] = pos
            pos += 1
        queue.append(appt)
    avg = service.get("avg_minutes_per_person", 15)
    return {
        "service_id": service_id,
        "service_name": service["name"],
        "provider_name": service["provider_name"],
        "status": service["status"],
        "avg_minutes_per_person": avg,
        "queue": queue,
        "now_serving": next((a for a in queue if a["status"] == "serving"), None),
        "waiting_count": sum(1 for a in queue if a["status"] == "waiting"),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

async def broadcast_queue(service_id: str):
    snap = await build_queue_snapshot(service_id)
    await manager.broadcast(service_id, {"type": "queue_update", "data": snap})

# ============ AUTH ROUTES ============
@api_router.post("/auth/register", response_model=TokenOut)
async def register(body: RegisterIn):
    existing = await db.users.find_one({"email": body.email.lower()})
    if existing:
        raise HTTPException(400, "Email already registered")
    if body.role not in ("customer", "staff"):
        # Admin role can NEVER be created via public registration.
        # Only one seeded admin exists, managed via /admin endpoints.
        raise HTTPException(403, "Admin accounts cannot be self-registered")
    user_id = f"user_{uuid.uuid4().hex[:12]}"
    doc = {
        "user_id": user_id,
        "email": body.email.lower(),
        "name": body.name,
        "role": body.role,
        "service_id": body.service_id,
        "phone": body.phone,
        "address": "",
        "photo": "",
        "password": hash_password(body.password),
        "created_at": datetime.now(timezone.utc),
    }
    await db.users.insert_one(doc)
    token = create_token(user_id)
    user_clean = {k: v for k, v in doc.items() if k != "password"}
    return TokenOut(access_token=token, user=User(**user_clean))

@api_router.post("/auth/login", response_model=TokenOut)
async def login(body: LoginIn):
    doc = await db.users.find_one({"email": body.email.lower()})
    if not doc or not verify_password(body.password, doc.get("password", "")):
        raise HTTPException(401, "Invalid credentials")
    token = create_token(doc["user_id"])
    user_clean = {k: v for k, v in doc.items() if k not in ("password", "_id")}
    # Log activity for staff (so doctor can audit)
    if doc.get("role") == "staff":
        try:
            await db.activity_log.insert_one({
                "activity_id": f"act_{uuid.uuid4().hex[:10]}",
                "user_id": doc["user_id"],
                "user_name": doc.get("name", ""),
                "user_email": doc.get("email", ""),
                "service_id": doc.get("service_id"),
                "staff_role": doc.get("staff_role", "owner"),
                "event_type": "login",
                "detail": "Signed in",
                "created_at": datetime.now(timezone.utc),
            })
        except Exception:
            pass
    return TokenOut(access_token=token, user=User(**user_clean))

@api_router.get("/auth/me", response_model=User)
async def me(user: User = Depends(get_current_user)):
    return user

@api_router.put("/auth/me", response_model=User)
async def update_me(body: ProfileUpdateIn, user: User = Depends(get_current_user)):
    # Assistants (staff with staff_role='assistant') are view-only — no profile edits
    if user.role == "staff" and (user.staff_role or "owner") == "assistant":
        raise HTTPException(403, "Assistant accounts are view-only. Ask the doctor to update your profile.")
    update = {k: v for k, v in body.dict().items() if v is not None}
    if update:
        await db.users.update_one({"user_id": user.user_id}, {"$set": update})
    doc = await db.users.find_one({"user_id": user.user_id}, {"_id": 0, "password": 0})
    return User(**doc)


# ============ PASSWORD RESET ============
import secrets
import re
import httpx

class ForgotPasswordIn(BaseModel):
    email: EmailStr

class ResetPasswordIn(BaseModel):
    email: EmailStr
    code: str
    new_password: str


@api_router.post("/auth/forgot-password")
async def forgot_password(body: ForgotPasswordIn):
    """Generates a 6-digit reset code valid for 15 min and mails it (mock).
    Always returns the same generic response — never reveals whether an email
    exists, to prevent account enumeration.
    """
    email = body.email.lower().strip()
    doc = await db.users.find_one({"email": email}, {"_id": 0, "user_id": 1, "name": 1, "email": 1})
    if doc:
        code = f"{secrets.randbelow(1_000_000):06d}"
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)
        # Invalidate any previous codes for this email
        await db.password_resets.delete_many({"email": email})
        await db.password_resets.insert_one({
            "reset_id": f"rst_{uuid.uuid4().hex[:12]}",
            "email": email,
            "user_id": doc["user_id"],
            "code": code,
            "expires_at": expires_at,
            "used": False,
            "created_at": datetime.now(timezone.utc),
        })
        subject = "🔐 Your SWIQ password reset code"
        pretty_name = doc.get("name") or "there"
        body_txt = (
            f"Hi {pretty_name},\n\n"
            f"Use the code below to reset your SWIQ password. It expires in 15 minutes.\n\n"
            f"   Code:  {code}\n\n"
            f"If you didn't request this, you can safely ignore this email — "
            f"your password will not be changed.\n\n— SWIQ"
        )
        send_email_mock(email, subject, body_txt)
    return {"ok": True, "message": "If an account exists for that email, a reset code has been sent."}


@api_router.post("/auth/reset-password", response_model=TokenOut)
async def reset_password(body: ResetPasswordIn):
    email = body.email.lower().strip()
    code = (body.code or "").strip()
    new_pw = body.new_password or ""
    if len(new_pw) < 6:
        raise HTTPException(400, "Password must be at least 6 characters long.")
    if not re.fullmatch(r"\d{6}", code):
        raise HTTPException(400, "The reset code must be a 6-digit number.")

    rec = await db.password_resets.find_one({"email": email, "code": code, "used": False})
    if not rec:
        raise HTTPException(400, "Invalid or expired reset code. Please request a new one.")
    exp = rec.get("expires_at")
    if isinstance(exp, str):
        try:
            exp = datetime.fromisoformat(exp.replace("Z", "+00:00"))
        except Exception:
            exp = None
    if exp and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp and exp < datetime.now(timezone.utc):
        raise HTTPException(400, "This reset code has expired. Please request a new one.")

    doc = await db.users.find_one({"email": email})
    if not doc:
        raise HTTPException(400, "Account no longer exists.")

    await db.users.update_one(
        {"user_id": doc["user_id"]},
        {"$set": {"password": hash_password(new_pw)}},
    )
    await db.password_resets.update_one(
        {"reset_id": rec["reset_id"]},
        {"$set": {"used": True, "used_at": datetime.now(timezone.utc)}},
    )
    # Return fresh token so user is auto-signed-in after reset
    token = create_token(doc["user_id"])
    user_clean = {k: v for k, v in doc.items() if k not in ("password", "_id")}
    send_email_mock(
        email,
        "✅ Your SWIQ password was changed",
        f"Hi {doc.get('name') or 'there'},\n\n"
        f"Your password was just changed. If this wasn't you, please contact support immediately.\n\n— SWIQ",
    )
    return TokenOut(access_token=token, user=User(**user_clean))


# ============ GOOGLE SOCIAL LOGIN (via Emergent OAuth) ============
class GoogleSessionIn(BaseModel):
    session_id: str


@api_router.post("/auth/google/session", response_model=TokenOut)
async def google_session(body: GoogleSessionIn):
    """Exchange an Emergent OAuth session_id for our own JWT.
    Flow: frontend redirects user to https://auth.emergentagent.com/?redirect=<url>.
    Emergent redirects back to <url>#session_id=..., frontend posts it here.
    We call Emergent's session-data endpoint to read the verified Google profile,
    find/create a user, then issue our existing JWT so the frontend's loginWithToken() works.
    """
    sid = (body.session_id or "").strip()
    if not sid:
        raise HTTPException(400, "Missing session_id")
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
                headers={"X-Session-ID": sid},
            )
        if resp.status_code != 200:
            raise HTTPException(401, "Google session could not be verified. Please try again.")
        data = resp.json() or {}
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"google oauth err: {e}")
        raise HTTPException(502, "Could not reach the Google authentication server.")

    email = (data.get("email") or "").lower().strip()
    name = data.get("name") or (email.split("@")[0] if email else "User")
    picture = data.get("picture") or ""
    if not email:
        raise HTTPException(400, "Google did not return an email address for this account.")

    existing = await db.users.find_one({"email": email})
    if existing:
        updates: Dict = {}
        if name and not existing.get("name"):
            updates["name"] = name
        if picture and not existing.get("photo"):
            updates["photo"] = picture
        if updates:
            await db.users.update_one({"user_id": existing["user_id"]}, {"$set": updates})
        user_doc = await db.users.find_one({"user_id": existing["user_id"]}, {"_id": 0, "password": 0})
    else:
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        await db.users.insert_one({
            "user_id": user_id,
            "email": email,
            "name": name,
            "role": "customer",
            "staff_role": "owner",
            "phone": "",
            "address": "",
            "photo": picture,
            "password": hash_password(secrets.token_urlsafe(24)),
            "auth_provider": "google",
            "created_at": datetime.now(timezone.utc),
        })
        user_doc = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password": 0})

    tok = create_token(user_doc["user_id"])
    return TokenOut(access_token=tok, user=User(**user_doc))


# ============ FIREBASE BRIDGE ============
class FirebaseBridgeIn(BaseModel):
    id_token: str
    name: Optional[str] = None
    auth_provider: Optional[str] = None  # "password" | "google.com" | "apple.com"


@api_router.post("/auth/firebase-bridge", response_model=TokenOut)
async def firebase_bridge(body: FirebaseBridgeIn):
    """Exchange a Firebase ID token for our backend JWT.

    NOTE (security): For MVP we decode the token WITHOUT verifying the signature.
    For production swap with `firebase-admin` (auth.verify_id_token) using a
    Firebase service-account key, or validate against Google's JWKs.
    """
    raw = (body.id_token or "").strip()
    if not raw:
        raise HTTPException(400, "Missing id_token")
    try:
        claims = jwt.get_unverified_claims(raw)
    except Exception:
        raise HTTPException(401, "Could not parse Firebase token.")

    email = (claims.get("email") or "").lower().strip()
    if not email:
        raise HTTPException(400, "Firebase token has no email claim.")
    name = body.name or claims.get("name") or claims.get("displayName") or email.split("@")[0]
    picture = claims.get("picture") or ""
    provider = body.auth_provider or (claims.get("firebase") or {}).get("sign_in_provider") or "password"

    existing = await db.users.find_one({"email": email})
    if existing:
        updates: Dict = {}
        if name and not existing.get("name"):
            updates["name"] = name
        if picture and not existing.get("photo"):
            updates["photo"] = picture
        if provider and not existing.get("auth_provider"):
            updates["auth_provider"] = provider
        if updates:
            await db.users.update_one({"user_id": existing["user_id"]}, {"$set": updates})
        user_doc = await db.users.find_one({"user_id": existing["user_id"]}, {"_id": 0, "password": 0})
    else:
        new_uid = f"user_{uuid.uuid4().hex[:12]}"
        await db.users.insert_one({
            "user_id": new_uid,
            "email": email,
            "name": name,
            "role": "customer",
            "staff_role": "owner",
            "phone": "",
            "address": "",
            "photo": picture,
            "password": hash_password(secrets.token_urlsafe(24)),
            "auth_provider": provider,
            "firebase_uid": claims.get("sub") or claims.get("user_id") or "",
            "created_at": datetime.now(timezone.utc),
        })
        user_doc = await db.users.find_one({"user_id": new_uid}, {"_id": 0, "password": 0})

    tkn = create_token(user_doc["user_id"])
    return TokenOut(access_token=tkn, user=User(**user_doc))



# ============ SERVICE ROUTES ============
@api_router.get("/services", response_model=List[Service])
async def list_services(category: Optional[str] = None):
    q = {}
    if category:
        q["category"] = category
    docs = await db.services.find(q, {"_id": 0}).sort("created_at", 1).to_list(500)
    for d in docs:
        d["has_published_availability"] = _has_any_availability(d)
    return [Service(**d) for d in docs]

@api_router.get("/services/by-code/{code}", response_model=Service)
async def get_service_by_code(code: str):
    doc = await db.services.find_one({"client_code": code.upper()}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Invalid code")
    doc["has_published_availability"] = _has_any_availability(doc)
    return Service(**doc)

@api_router.get("/services/{service_id}", response_model=Service)
async def get_service(service_id: str):
    # Enforce subscription — if owner's sub/trial is expired, ensure service is closed
    await enforce_client_access(service_id)
    doc = await db.services.find_one({"service_id": service_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Service not found")
    doc["has_published_availability"] = _has_any_availability(doc)
    return Service(**doc)

@api_router.post("/services", response_model=Service)
async def create_service(body: ServiceCreate, user: User = Depends(require_admin)):
    service_id = f"svc_{uuid.uuid4().hex[:10]}"
    doc = {
        "service_id": service_id,
        **body.dict(),
        "status": "running",
        "client_code": gen_client_code(body.category),
        "created_at": datetime.now(timezone.utc),
    }
    await db.services.insert_one(doc)
    doc.pop("_id", None)
    return Service(**doc)

@api_router.post("/services/{service_id}/status", response_model=Service)
async def update_status(service_id: str, body: StatusUpdateIn, user: User = Depends(require_owner_only)):
    # Manual statuses only — `closed` is reserved for the system (subscription expiry).
    if body.status not in ("running", "paused", "offline"):
        raise HTTPException(400, "Invalid status. Use running | paused | offline.")
    prior = await db.services.find_one({"service_id": service_id}, {"_id": 0})
    res = await db.services.find_one_and_update(
        {"service_id": service_id},
        {"$set": {"status": body.status}},
        projection={"_id": 0},
        return_document=True,
    )
    if not res:
        raise HTTPException(404, "Service not found")
    # Phase 3 notification: announce status change to every customer with an
    # active appointment for this service so they hear about pause / offline /
    # resume events without having to refresh.
    if prior and prior.get("status") != body.status:
        svc_name = res.get("name") or "Provider"
        active_apts = await db.appointments.find(
            {"service_id": service_id, "status": {"$in": ["waiting", "scheduled", "serving"]}},
            {"_id": 0, "user_id": 1},
        ).to_list(500)
        for ap in active_apts:
            uid = ap.get("user_id")
            if not uid:
                continue
            if body.status == "running":
                await create_notification(uid, "queue_started", f"🟢 {svc_name} resumed the queue", "The provider is now serving customers.", {"service_id": service_id})
            elif body.status == "paused":
                await create_notification(uid, "queue_paused", f"⏸ {svc_name} paused the queue", "Your slot is preserved. We'll notify you when service resumes.", {"service_id": service_id})
            elif body.status == "offline":
                await create_notification(uid, "queue_offline", f"🔴 {svc_name} went offline", "Your scheduled bookings are still safe. The provider will resume shortly.", {"service_id": service_id})
    await broadcast_queue(service_id)
    return Service(**res)

@api_router.post("/services/{service_id}/availability", response_model=Service)
async def update_availability(service_id: str, body: AvailabilityUpdateIn, user: User = Depends(require_owner_or_admin)):
    update = {k: v for k, v in body.dict().items() if v is not None}
    if not update:
        raise HTTPException(400, "Nothing to update")
    # Reconcile: if a date has any enabled override shift, it MUST NOT be in
    # unavailable_dates. Enabling shifts is an explicit "I'm available" signal
    # that wins over a previously-set day-off marker.
    overrides = update.get("date_shift_overrides") or {}
    unavail = list(update.get("unavailable_dates") or [])
    if overrides and unavail:
        cleaned = []
        for d in unavail:
            shifts = overrides.get(d) or []
            if not any((s or {}).get("enabled") for s in shifts):
                cleaned.append(d)
        update["unavailable_dates"] = cleaned
    res = await db.services.find_one_and_update(
        {"service_id": service_id},
        {"$set": update},
        projection={"_id": 0},
        return_document=True,
    )
    if not res:
        raise HTTPException(404, "Service not found")
    return Service(**res)

# ============ SERVER TIME (single source of truth) ============
@api_router.get("/server/time")
async def get_server_time(tz: Optional[str] = None):
    """Return the canonical server clock so every device shows the same "today".
    Optional `?tz=Asia/Kolkata` query param overrides the default tz used to
    compute `today_iso` (date string in that local tz)."""
    try:
        zone = ZoneInfo(tz) if tz else ZoneInfo(DEFAULT_TZ)
    except Exception:
        zone = ZoneInfo(DEFAULT_TZ)
    now_utc = datetime.now(timezone.utc)
    now_local = now_utc.astimezone(zone)
    return {
        "utc": now_utc.isoformat(),
        "local": now_local.isoformat(),
        "today_iso": now_local.strftime("%Y-%m-%d"),
        "now_hhmm": now_local.strftime("%H:%M"),
        "timezone": str(zone),
    }

@api_router.get("/services/{service_id}/stats")
async def service_stats(service_id: str, date: str, user: User = Depends(require_staff)):
    """Daily stats for a service: attended (done), cancelled, skipped, waiting, total."""
    day_start = datetime.fromisoformat(date).replace(tzinfo=timezone.utc)
    day_end = day_start + timedelta(days=1)
    docs = await db.appointments.find({
        "service_id": service_id,
        "$or": [
            {"scheduled_date": date},
            {"scheduled_date": None, "booked_at": {"$gte": day_start, "$lt": day_end}},
        ],
    }, {"_id": 0, "status": 1, "cancelled_by": 1}).to_list(1000)
    counts = {"attended": 0, "cancelled_by_customer": 0, "cancelled_by_staff": 0, "skipped": 0, "waiting": 0, "scheduled": 0, "serving": 0, "total": len(docs)}
    for d in docs:
        s = d.get("status")
        if s == "done":
            counts["attended"] += 1
        elif s == "cancelled":
            if d.get("cancelled_by") == "staff":
                counts["cancelled_by_staff"] += 1
            else:
                counts["cancelled_by_customer"] += 1
        elif s == "skipped":
            counts["skipped"] += 1
        elif s == "waiting":
            counts["waiting"] += 1
        elif s == "serving":
            counts["serving"] += 1
        elif s == "scheduled":
            counts["scheduled"] += 1
    counts["no_show"] = counts["cancelled_by_customer"] + counts["skipped"]
    return {"date": date, "service_id": service_id, **counts}

def _minutes(hhmm: str) -> int:
    h, m = map(int, hhmm.split(":"))
    return h * 60 + m

def _fmt(mins: int) -> str:
    return f"{(mins // 60) % 24:02d}:{mins % 60:02d}"

def _shifts_for_date(service: Dict, date: str) -> List[Dict]:
    """Return enabled shifts for the given date. Per-date overrides win, else default shifts.
    Returns an empty list when the provider has not published any availability —
    we no longer fall back to legacy working_hours_start/end so brand-new services
    correctly show "no slots" until the client schedules availability."""
    overrides = service.get("date_shift_overrides") or {}
    if date in overrides and overrides[date]:
        raw = overrides[date]
    elif service.get("shifts"):
        raw = service["shifts"]
    else:
        raw = []
    # Only keep enabled shifts with a valid HH:MM window.
    out: List[Dict] = []
    for s in raw:
        if not s.get("enabled", True):
            continue
        try:
            if _minutes(s["end"]) > _minutes(s["start"]):
                out.append({**s, "enabled": True})
        except Exception:
            continue
    return out

def _has_any_availability(service: Dict) -> bool:
    """True iff the provider has published at least one enabled shift —
    either in their default `shifts` array or in any per-date override."""
    for sh in (service.get("shifts") or []):
        if not sh.get("enabled", True):
            continue
        try:
            if _minutes(sh["end"]) > _minutes(sh["start"]):
                return True
        except Exception:
            continue
    for _date, shifts in (service.get("date_shift_overrides") or {}).items():
        for sh in (shifts or []):
            if not sh.get("enabled", True):
                continue
            try:
                if _minutes(sh["end"]) > _minutes(sh["start"]):
                    return True
            except Exception:
                continue
    return False

# ============ TIME / TIMEZONE HELPERS ============
# Server time (UTC) is the source of truth. Each service has a local timezone
# (default Asia/Kolkata for India audience). Past slots are computed against
# the service's local "now" so a 9:00 AM slot means 9:00 AM in the provider's
# city — never the customer's device clock (which can be wrong / spoofed).
DEFAULT_TZ = "Asia/Kolkata"

def _service_tz(service: Dict) -> ZoneInfo:
    name = (service.get("timezone") or DEFAULT_TZ).strip() or DEFAULT_TZ
    try:
        return ZoneInfo(name)
    except Exception:
        return ZoneInfo(DEFAULT_TZ)

def _service_local_now(service: Dict) -> datetime:
    return datetime.now(timezone.utc).astimezone(_service_tz(service))

def _is_past_slot(service: Dict, date_iso: str, time_hhmm: str) -> bool:
    """True iff the (date_iso, time_hhmm) slot is strictly in the past relative
    to the service's local timezone clock. A slot is considered past once its
    start minute has elapsed."""
    try:
        tz = _service_tz(service)
        slot_dt = datetime.fromisoformat(f"{date_iso}T{time_hhmm}:00").replace(tzinfo=tz)
        now_local = datetime.now(timezone.utc).astimezone(tz)
        return slot_dt <= now_local
    except Exception:
        return False


@api_router.get("/services/{service_id}/slots")
async def get_slots(service_id: str, date: str):
    """Get available time slots for a given date (YYYY-MM-DD).
    Supports up to 4 shifts per day (morning / afternoon / evening / night)."""
    # Enforce subscription — if owner's sub/trial is expired, ensure service is closed
    await enforce_client_access(service_id)
    service = await db.services.find_one({"service_id": service_id}, {"_id": 0})
    if not service:
        raise HTTPException(404, "Service not found")
    # Lock all slots when service is closed (subscription expired or owner paused it)
    if service.get("status") == "closed":
        return {
            "date": date,
            "available": False,
            "reason": "Service is currently locked. Bookings will resume once the provider reactivates their subscription.",
            "slots": [],
            "shifts": [],
            "locked": True,
        }
    unavailable = service.get("unavailable_dates", [])
    if date in unavailable:
        return {"date": date, "available": False, "reason": "Marked unavailable", "slots": [], "shifts": []}

    step_default = service.get("slot_minutes", 15)
    capacity = service.get("slot_capacity", 1)
    blocked = set((service.get("unavailable_slots", {}) or {}).get(date, []))
    day_shifts = _shifts_for_date(service, date)

    if not day_shifts:
        return {"date": date, "available": False, "reason": "No shifts configured for this date", "slots": [], "shifts": []}

    # Generate slots per shift so the UI can render them in sections.
    all_times: List[str] = []
    grouped: List[Dict] = []
    for sh in day_shifts:
        start_m = _minutes(sh["start"])
        end_m = _minutes(sh["end"])
        step = int(sh.get("slot_minutes") or step_default)
        if step <= 0:
            step = step_default
        times: List[str] = []
        cur = start_m
        while cur + step <= end_m:
            t = _fmt(cur)
            times.append(t)
            cur += step
        grouped.append({
            "label": sh.get("label", "Shift"),
            "start": sh["start"],
            "end": sh["end"],
            "slot_minutes": step,
            "slots": times,
        })
        all_times.extend(times)

    # Deduplicate while keeping chronological order
    seen: set = set()
    slot_times: List[str] = []
    for t in sorted(all_times):
        if t not in seen:
            seen.add(t)
            slot_times.append(t)

    bookings = await db.appointments.find({
        "service_id": service_id,
        "scheduled_date": date,
        "status": {"$in": ["scheduled", "waiting", "serving"]},
    }, {"_id": 0, "scheduled_time": 1}).to_list(1000)
    counts: Dict[str, int] = {}
    for b in bookings:
        t = b.get("scheduled_time")
        if t:
            counts[t] = counts.get(t, 0) + 1

    slots = [
        {
            "time": t,
            "booked": counts.get(t, 0),
            "capacity": capacity,
            "blocked": t in blocked,
            "past": _is_past_slot(service, date, t),
            "available": (
                (t not in blocked)
                and (counts.get(t, 0) < capacity)
                and (not _is_past_slot(service, date, t))
            ),
        }
        for t in slot_times
    ]
    # Attach a `shift` label onto each slot so client UIs can section them.
    for s in slots:
        s_min = _minutes(s["time"])
        for sh in day_shifts:
            if _minutes(sh["start"]) <= s_min < _minutes(sh["end"]):
                s["shift"] = sh.get("label", "Shift")
                break
        else:
            s["shift"] = ""
    tz_name = (service.get("timezone") or DEFAULT_TZ)
    now_local = _service_local_now(service)
    return {
        "date": date,
        "available": True,
        "slots": slots,
        "capacity": capacity,
        "shifts": day_shifts,
        "timezone": tz_name,
        "server_now": now_local.isoformat(),
        "server_now_hhmm": now_local.strftime("%H:%M"),
    }

@api_router.get("/services/{service_id}/queue")
async def get_queue(service_id: str):
    return await build_queue_snapshot(service_id)

# ============ APPOINTMENT ROUTES ============
@api_router.post("/appointments", response_model=Appointment)
async def book(body: BookIn, user: User = Depends(get_current_user)):
    service = await db.services.find_one({"service_id": body.service_id}, {"_id": 0})
    if not service:
        raise HTTPException(404, "Service not found")
    if service["status"] == "closed":
        # Reserved for system-set lock (subscription expired).
        raise HTTPException(400, "Service is currently locked. Bookings will resume once the provider reactivates their subscription.")
    if service["status"] == "paused":
        # Queue temporarily paused — only future scheduled bookings allowed.
        if not (body.scheduled_date and body.scheduled_time):
            raise HTTPException(400, "Provider has paused the live queue. Please book a future time slot instead.")
    # Note: status == "offline" still allows both scheduled and live-queue bookings —
    # the provider will fulfil them when they come back online.
    # Block all bookings (scheduled + live-queue) until provider publishes availability
    if not _has_any_availability(service):
        raise HTTPException(400, "Provider has not published availability yet. Please check back later.")
    # Reject scheduled bookings whose date+time has already passed (server-time check)
    if body.scheduled_date and body.scheduled_time:
        if _is_past_slot(service, body.scheduled_date, body.scheduled_time):
            raise HTTPException(400, "This time slot has already passed. Please pick a future slot.")
    # Check if user already has active appointment for this service
    existing = await db.appointments.find_one({
        "service_id": body.service_id,
        "user_id": user.user_id,
        "status": {"$in": ["waiting", "serving"]},
    })
    if existing:
        raise HTTPException(400, "You are already in queue for this service")
    # Generate token number - count all past + current appointments for service today
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    token_count = await db.appointments.count_documents({
        "service_id": body.service_id,
        "booked_at": {"$gte": today_start},
    })
    appt_id = f"appt_{uuid.uuid4().hex[:10]}"
    is_scheduled = bool(body.scheduled_date and body.scheduled_time)
    status = "scheduled" if is_scheduled else "waiting"
    # Update profile phone if provided
    if body.phone and not user.phone:
        await db.users.update_one({"user_id": user.user_id}, {"$set": {"phone": body.phone}})
    doc = {
        "appointment_id": appt_id,
        "service_id": body.service_id,
        "user_id": user.user_id,
        "user_name": user.name,
        "user_phone": body.phone or user.phone or "",
        "status": status,
        "position": 0,
        "queue_number": token_count + 1,
        "scheduled_date": body.scheduled_date,
        "scheduled_time": body.scheduled_time,
        "booked_at": datetime.now(timezone.utc),
        "started_at": None,
        "finished_at": None,
    }
    await db.appointments.insert_one(doc)
    doc.pop("_id", None)
    await broadcast_queue(body.service_id)
    # Notifications + emails (best-effort)
    try:
        owner = await db.users.find_one({"service_id": body.service_id, "role": "staff", "staff_role": {"$ne": "assistant"}}, {"_id": 0, "user_id": 1, "name": 1, "email": 1})
        svc_name = service.get("name", "")
        date_s = body.scheduled_date or ""
        time_s = to_12h(body.scheduled_time) if body.scheduled_time else ""
        # Notify customer
        subj, msg_body = email_for_booking_customer(user.name, svc_name, date_s, time_s, token_count + 1)
        await notify_and_email(
            user.user_id, user.email,
            "booking_confirmed", f"Booking confirmed · {svc_name}",
            f"Token #{token_count + 1}" + (f" · {date_s} {time_s}" if is_scheduled else " · Live queue"),
            subj, msg_body,
            {"appointment_id": appt_id, "service_id": body.service_id},
        )
        # Notify staff owner
        if owner:
            subj2, body2 = email_for_booking_staff(owner.get("name", "there"), user.name, svc_name, date_s, time_s)
            await notify_and_email(
                owner["user_id"], owner.get("email", ""),
                "booking_new", "New booking",
                f"{user.name}" + (f" · {date_s} {time_s}" if is_scheduled else " · Joined live queue"),
                subj2, body2,
                {"appointment_id": appt_id, "service_id": body.service_id},
            )
    except Exception as e:
        logger.warning(f"notify/email err on book: {e}")
    return Appointment(**doc)

@api_router.get("/appointments/mine", response_model=List[Appointment])
async def my_appointments(user: User = Depends(get_current_user)):
    docs = await db.appointments.find(
        {"user_id": user.user_id}, {"_id": 0}
    ).sort("booked_at", -1).to_list(500)
    return [Appointment(**d) for d in docs]

@api_router.get("/appointments/active")
async def my_active(user: User = Depends(get_current_user)):
    """Get user's active appointment with queue position + ETA."""
    appt = await db.appointments.find_one(
        {"user_id": user.user_id, "status": {"$in": ["waiting", "serving"]}},
        {"_id": 0}
    )
    if not appt:
        return {"active": None}
    snap = await build_queue_snapshot(appt["service_id"])
    # compute my position
    my_pos = 0
    for a in snap["queue"]:
        if a["appointment_id"] == appt["appointment_id"]:
            my_pos = a["position"]
            break
    eta_minutes = my_pos * snap["avg_minutes_per_person"]
    return {
        "active": {
            **appt,
            "position": my_pos,
            "eta_minutes": eta_minutes,
            "service_name": snap["service_name"],
            "provider_name": snap["provider_name"],
            "service_status": snap["status"],
            "now_serving": snap["now_serving"],
        }
    }

@api_router.delete("/appointments/{appointment_id}")
async def cancel(appointment_id: str, body: Optional[CancelIn] = None, user: User = Depends(get_current_user)):
    appt = await db.appointments.find_one({"appointment_id": appointment_id}, {"_id": 0})
    if not appt:
        raise HTTPException(404, "Not found")
    if appt["user_id"] != user.user_id and user.role not in ("staff", "admin"):
        raise HTTPException(403, "Forbidden")
    reason = (body.reason if body else "") or ""
    cancelled_by = "customer" if appt["user_id"] == user.user_id else "staff"
    await db.appointments.update_one(
        {"appointment_id": appointment_id},
        {"$set": {
            "status": "cancelled",
            "cancellation_reason": reason,
            "cancelled_by": cancelled_by,
            "finished_at": datetime.now(timezone.utc),
        }},
    )
    await broadcast_queue(appt["service_id"])
    # Notify the OTHER party
    try:
        service = await db.services.find_one({"service_id": appt["service_id"]}, {"_id": 0, "name": 1})
        svc_name = service.get("name", "") if service else ""
        if cancelled_by == "customer":
            # Notify staff owner
            owner = await db.users.find_one({"service_id": appt["service_id"], "role": "staff", "staff_role": {"$ne": "assistant"}}, {"_id": 0, "user_id": 1, "email": 1, "name": 1})
            if owner:
                subj, msg = email_for_cancel(owner.get("name", ""), svc_name, "the customer", reason)
                await notify_and_email(
                    owner["user_id"], owner.get("email", ""),
                    "booking_cancelled_by_customer", "Booking cancelled",
                    f"{appt.get('user_name','Customer')} cancelled their appointment" + (f" · {reason}" if reason else ""),
                    subj, msg,
                    {"appointment_id": appointment_id, "service_id": appt["service_id"]},
                )
        else:
            # Notify customer
            cust = await db.users.find_one({"user_id": appt["user_id"]}, {"_id": 0, "email": 1, "name": 1})
            if cust:
                subj, msg = email_for_cancel(cust.get("name", ""), svc_name, "the service provider", reason)
                await notify_and_email(
                    cust["user_id"] if "user_id" in cust else appt["user_id"],
                    cust.get("email", ""),
                    "booking_cancelled_by_staff", f"Cancelled · {svc_name}",
                    "Your appointment was cancelled" + (f" · {reason}" if reason else ""),
                    subj, msg,
                    {"appointment_id": appointment_id, "service_id": appt["service_id"]},
                )
    except Exception as e:
        logger.warning(f"notify err on cancel: {e}")
    return {"ok": True}

@api_router.post("/appointments/{appointment_id}/cancel")
async def cancel_with_reason(appointment_id: str, body: CancelIn, user: User = Depends(get_current_user)):
    """Explicit cancel with reason (alternative to DELETE for POST-only clients)."""
    return await cancel(appointment_id, body, user)

@api_router.post("/appointments/{appointment_id}/reschedule", response_model=Appointment)
async def reschedule_appointment(appointment_id: str, body: RescheduleIn, user: User = Depends(get_current_user)):
    appt = await db.appointments.find_one({"appointment_id": appointment_id}, {"_id": 0})
    if not appt:
        raise HTTPException(404, "Not found")
    if appt["user_id"] != user.user_id and user.role not in ("staff", "admin"):
        raise HTTPException(403, "Forbidden")
    prev = f"{appt.get('scheduled_date') or '-'} {appt.get('scheduled_time') or '-'}"
    updated = await db.appointments.find_one_and_update(
        {"appointment_id": appointment_id},
        {"$set": {
            "scheduled_date": body.scheduled_date,
            "scheduled_time": body.scheduled_time,
            "status": "scheduled",
            "rescheduled_from": prev,
        }},
        projection={"_id": 0},
        return_document=True,
    )
    await broadcast_queue(appt["service_id"])
    # Notify the other party
    try:
        service = await db.services.find_one({"service_id": appt["service_id"]}, {"_id": 0, "name": 1})
        svc_name = service.get("name", "") if service else ""
        new_time = to_12h(body.scheduled_time)
        # Who initiated? If the requester is the customer, notify staff, else notify customer
        if appt["user_id"] == user.user_id:
            owner = await db.users.find_one({"service_id": appt["service_id"], "role": "staff", "staff_role": {"$ne": "assistant"}}, {"_id": 0, "user_id": 1, "email": 1, "name": 1})
            if owner:
                subj, msg = email_for_reschedule(owner.get("name", ""), svc_name, body.scheduled_date, new_time)
                await notify_and_email(
                    owner["user_id"], owner.get("email", ""),
                    "booking_rescheduled", "Appointment rescheduled",
                    f"{appt.get('user_name','Customer')} moved to {body.scheduled_date} {new_time}",
                    subj, msg,
                    {"appointment_id": appointment_id, "service_id": appt["service_id"]},
                )
        else:
            cust = await db.users.find_one({"user_id": appt["user_id"]}, {"_id": 0, "email": 1, "name": 1})
            if cust:
                subj, msg = email_for_reschedule(cust.get("name", ""), svc_name, body.scheduled_date, new_time)
                await notify_and_email(
                    appt["user_id"], cust.get("email", ""),
                    "booking_rescheduled", f"Rescheduled · {svc_name}",
                    f"Moved to {body.scheduled_date} {new_time}",
                    subj, msg,
                    {"appointment_id": appointment_id, "service_id": appt["service_id"]},
                )
    except Exception as e:
        logger.warning(f"notify err on reschedule: {e}")
    return Appointment(**updated)

@api_router.get("/appointments/by-date")
async def appointments_by_date(service_id: str, date: str, user: User = Depends(require_staff)):
    """Staff view: list all appointments for a service on a specific date."""
    docs = await db.appointments.find({
        "service_id": service_id,
        "$or": [
            {"scheduled_date": date},
            {"booked_at": {"$gte": datetime.fromisoformat(date).replace(tzinfo=timezone.utc),
                           "$lt": datetime.fromisoformat(date).replace(tzinfo=timezone.utc) + timedelta(days=1)},
             "scheduled_date": None},
        ],
    }, {"_id": 0}).sort("scheduled_time", 1).to_list(500)
    return {"date": date, "appointments": docs}

@api_router.get("/users/{user_id}", response_model=User)
async def get_user(user_id: str, req_user: User = Depends(require_staff)):
    """Staff: view another user's profile."""
    if user_id.startswith("walkin_"):
        # Walk-ins aren't real users; return minimal info
        return User(user_id=user_id, email="", name="Walk-in", role="customer", phone="", address="", photo="", created_at=datetime.now(timezone.utc))
    doc = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password": 0})
    if not doc:
        raise HTTPException(404, "User not found")
    return User(**doc)

# ============ STAFF CONTROL ============
@api_router.post("/services/{service_id}/call-next")
async def call_next(service_id: str, user: User = Depends(require_staff)):
    # finish current serving
    await db.appointments.update_many(
        {"service_id": service_id, "status": "serving"},
        {"$set": {"status": "done", "finished_at": datetime.now(timezone.utc)}},
    )
    # Auto-promote any scheduled appointments whose slot time has arrived so
    # they become eligible for "next" (Call Next now correctly picks scheduled
    # bookings as well as live walk-ins, prioritising whoever has been booked
    # / scheduled longest).
    svc_for_promo = await db.services.find_one({"service_id": service_id}, {"_id": 0})
    if svc_for_promo:
        await _auto_promote_scheduled(service_id, svc_for_promo)
    # pick next waiting
    nxt = await db.appointments.find_one_and_update(
        {"service_id": service_id, "status": "waiting"},
        {"$set": {"status": "serving", "started_at": datetime.now(timezone.utc)}},
        sort=[("booked_at", 1)],
        projection={"_id": 0},
        return_document=True,
    )
    await broadcast_queue(service_id)
    # Notify current (their turn NOW) + next-in-line (almost their turn)
    try:
        svc = await db.services.find_one({"service_id": service_id}, {"_id": 0, "name": 1})
        svc_name = svc.get("name", "") if svc else ""
        if nxt and nxt.get("user_id") and not nxt["user_id"].startswith("walkin_"):
            cust = await db.users.find_one({"user_id": nxt["user_id"]}, {"_id": 0, "email": 1, "name": 1})
            await notify_and_email(
                nxt["user_id"], cust.get("email", "") if cust else "",
                "queue_now_serving", "It's your turn!",
                f"Please head to {svc_name}. Token #{nxt.get('queue_number','')}",
                f"🔔 It's your turn at {svc_name}",
                f"Hi,\n\nYour turn has arrived at {svc_name}.\nPlease check in at the counter.\n\n— SWIQ",
                {"service_id": service_id, "appointment_id": nxt.get("appointment_id")},
            )
            # Notify next-in-line
            following = await db.appointments.find_one(
                {"service_id": service_id, "status": "waiting"},
                sort=[("booked_at", 1)], projection={"_id": 0},
            )
            if following and following.get("user_id") and not following["user_id"].startswith("walkin_"):
                await create_notification(
                    following["user_id"], "queue_next",
                    "Almost your turn", f"You're #1 in line at {svc_name}",
                    {"service_id": service_id},
                )
    except Exception as e:
        logger.warning(f"notify err on call_next: {e}")
    return {"next": nxt}

@api_router.post("/services/{service_id}/skip/{appointment_id}")
async def skip_appointment(service_id: str, appointment_id: str, user: User = Depends(require_staff)):
    await db.appointments.update_one(
        {"appointment_id": appointment_id},
        {"$set": {"status": "skipped", "finished_at": datetime.now(timezone.utc)}},
    )
    await broadcast_queue(service_id)
    return {"ok": True}

@api_router.post("/services/{service_id}/walk-in", response_model=Appointment)
async def add_walkin(service_id: str, body: WalkInIn, user: User = Depends(require_staff)):
    """Staff manually adds a walk-in customer (not registered in app) to the queue."""
    service = await db.services.find_one({"service_id": service_id}, {"_id": 0})
    if not service:
        raise HTTPException(404, "Service not found")
    if service["status"] == "closed":
        raise HTTPException(400, "Service is closed")
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    token_count = await db.appointments.count_documents({
        "service_id": service_id,
        "booked_at": {"$gte": today_start},
    })
    appt_id = f"appt_{uuid.uuid4().hex[:10]}"
    walkin_user_id = f"walkin_{uuid.uuid4().hex[:8]}"
    is_scheduled = bool(body.scheduled_date and body.scheduled_time)
    doc = {
        "appointment_id": appt_id,
        "service_id": service_id,
        "user_id": walkin_user_id,
        "user_name": body.name + " (walk-in)",
        "user_phone": body.phone or "",
        "status": "scheduled" if is_scheduled else "waiting",
        "position": 0,
        "queue_number": token_count + 1,
        "scheduled_date": body.scheduled_date,
        "scheduled_time": body.scheduled_time,
        "booked_at": datetime.now(timezone.utc),
        "started_at": None,
        "finished_at": None,
    }
    await db.appointments.insert_one(doc)
    doc.pop("_id", None)
    await broadcast_queue(service_id)
    return Appointment(**doc)

@api_router.post("/services/{service_id}/complete/{appointment_id}")
async def complete_appointment(service_id: str, appointment_id: str, user: User = Depends(require_staff)):
    await db.appointments.update_one(
        {"appointment_id": appointment_id},
        {"$set": {"status": "done", "finished_at": datetime.now(timezone.utc)}},
    )
    await broadcast_queue(service_id)
    return {"ok": True}

# ============ WEBSOCKET ============
@api_router.websocket("/ws/queue/{service_id}")
async def ws_queue(websocket: WebSocket, service_id: str):
    await manager.connect(service_id, websocket)
    try:
        # Send initial snapshot
        snap = await build_queue_snapshot(service_id)
        await websocket.send_text(json.dumps({"type": "queue_update", "data": snap}, default=str))
        while True:
            # Just keep the connection alive; client can send pings
            await websocket.receive_text()
    except WebSocketDisconnect:
        await manager.disconnect(service_id, websocket)
    except Exception:
        await manager.disconnect(service_id, websocket)

# ============ SEED ============
@api_router.post("/seed")
async def seed():
    """Seed demo services and staff users (idempotent)."""
    sample_services = [
        {
            "service_id": "svc_demo_clinic",
            "name": "City Health Clinic",
            "category": "clinic",
            "provider_name": "Dr. Sarah Chen",
            "provider_email": "sarah.chen@cityhealth.demo",
            "description": "General physician consultation. Walk-ins welcome.",
            "image_url": "https://images.pexels.com/photos/5619462/pexels-photo-5619462.jpeg?auto=compress&cs=tinysrgb&w=940",
            "gallery": [
                "https://images.pexels.com/photos/40568/medical-appointment-doctor-healthcare-40568.jpeg?auto=compress&cs=tinysrgb&w=940",
                "https://images.pexels.com/photos/4173251/pexels-photo-4173251.jpeg?auto=compress&cs=tinysrgb&w=940",
            ],
            "avg_minutes_per_person": 12,
            "location": "Downtown · 12 Market Street",
            "map_url": "https://maps.google.com/?q=12+Market+Street+Downtown",
        },
        {
            "service_id": "svc_demo_dental",
            "name": "Bright Smile Dental",
            "category": "clinic",
            "provider_name": "Dr. Marcus Wei",
            "provider_email": "marcus@brightsmile.demo",
            "description": "Dental checkups and cleaning.",
            "image_url": "https://images.pexels.com/photos/3779705/pexels-photo-3779705.jpeg?auto=compress&cs=tinysrgb&w=940",
            "gallery": [
                "https://images.pexels.com/photos/3845810/pexels-photo-3845810.jpeg?auto=compress&cs=tinysrgb&w=940",
            ],
            "avg_minutes_per_person": 25,
            "location": "Midtown · 400 Park Ave",
            "map_url": "https://maps.google.com/?q=400+Park+Ave+Midtown",
        },
        {
            "service_id": "svc_demo_salon",
            "name": "Loom Hair Studio",
            "category": "salon",
            "provider_name": "Stylist Jamie",
            "provider_email": "jamie@loomhair.demo",
            "description": "Haircut, styling, and color.",
            "image_url": "https://images.pexels.com/photos/7195799/pexels-photo-7195799.jpeg?auto=compress&cs=tinysrgb&w=940",
            "gallery": [
                "https://images.pexels.com/photos/3993323/pexels-photo-3993323.jpeg?auto=compress&cs=tinysrgb&w=940",
                "https://images.pexels.com/photos/2040189/pexels-photo-2040189.jpeg?auto=compress&cs=tinysrgb&w=940",
            ],
            "avg_minutes_per_person": 40,
            "location": "Eastside · 8 Vine Lane",
            "map_url": "https://maps.google.com/?q=8+Vine+Lane+Eastside",
        },
        {
            "service_id": "svc_demo_barber",
            "name": "Classic Barber Co.",
            "category": "salon",
            "provider_name": "Barber Tom",
            "provider_email": "tom@classicbarber.demo",
            "description": "Traditional haircut and shave.",
            "image_url": "https://images.pexels.com/photos/1570807/pexels-photo-1570807.jpeg?auto=compress&cs=tinysrgb&w=940",
            "gallery": [],
            "avg_minutes_per_person": 20,
            "location": "Westside · 22 Oak St",
            "map_url": "https://maps.google.com/?q=22+Oak+St+Westside",
        },
        {
            "service_id": "svc_demo_rto",
            "name": "Passport Office Window 3",
            "category": "generic",
            "provider_name": "Counter 3",
            "provider_email": "support@passport.demo",
            "description": "Passport renewal appointments.",
            "image_url": "https://images.pexels.com/photos/34688847/pexels-photo-34688847.jpeg?auto=compress&cs=tinysrgb&w=940",
            "gallery": [],
            "avg_minutes_per_person": 8,
            "location": "Govt. Complex · Block C",
            "map_url": "https://maps.google.com/?q=Govt+Complex+Block+C",
        },
    ]
    for s in sample_services:
        exists = await db.services.find_one({"service_id": s["service_id"]})
        if not exists:
            s["status"] = "running"
            s["client_code"] = gen_client_code(s["category"])
            s["created_at"] = datetime.now(timezone.utc)
            await db.services.insert_one(s)
        else:
            # Backfill missing fields on existing seeded doc
            updates = {}
            if not exists.get("client_code"):
                updates["client_code"] = gen_client_code(s["category"])
            if not exists.get("provider_email"):
                updates["provider_email"] = s.get("provider_email", "")
            if not exists.get("gallery"):
                updates["gallery"] = s.get("gallery", [])
            if not exists.get("map_url"):
                updates["map_url"] = s.get("map_url", "")
            if updates:
                await db.services.update_one({"service_id": s["service_id"]}, {"$set": updates})

    # Seed staff + admin
    demo_users = [
        {"email": "admin@queuelive.com", "password": "admin123", "name": "Admin User", "role": "admin"},
        {"email": "doctor@queuelive.com", "password": "doctor123", "name": "Dr. Sarah Chen", "role": "staff", "service_id": "svc_demo_clinic"},
        {"email": "stylist@queuelive.com", "password": "stylist123", "name": "Stylist Jamie", "role": "staff", "service_id": "svc_demo_salon"},
        {"email": "demo@queuelive.com", "password": "demo123", "name": "Demo Customer", "role": "customer"},
    ]
    for u in demo_users:
        exists = await db.users.find_one({"email": u["email"]})
        if not exists:
            await db.users.insert_one({
                "user_id": f"user_{uuid.uuid4().hex[:12]}",
                "email": u["email"],
                "name": u["name"],
                "role": u["role"],
                "service_id": u.get("service_id"),
                "password": hash_password(u["password"]),
                "created_at": datetime.now(timezone.utc),
            })
    return {"ok": True, "seeded": True}


# ============ CATEGORIES ============
DEFAULT_CATEGORIES = [
    {"slug": "clinic", "label": "Clinic / Doctor", "icon": "medkit-outline"},
    {"slug": "salon", "label": "Salon / Beauty", "icon": "cut-outline"},
    {"slug": "dental", "label": "Dental", "icon": "happy-outline"},
    {"slug": "government", "label": "Government Office", "icon": "business-outline"},
    {"slug": "bank", "label": "Bank / Finance", "icon": "card-outline"},
    {"slug": "restaurant", "label": "Restaurant / Cafe", "icon": "restaurant-outline"},
    {"slug": "other", "label": "Other", "icon": "apps-outline"},
]

async def ensure_categories_seeded():
    count = await db.categories.count_documents({})
    if count == 0:
        for c in DEFAULT_CATEGORIES:
            await db.categories.insert_one({**c, "created_at": datetime.now(timezone.utc)})

@api_router.get("/categories")
async def list_categories(user: User = Depends(get_current_user)):
    cats = await db.categories.find({}, {"_id": 0}).sort("label", 1).to_list(200)
    return cats


# ============ CHANGE PASSWORD (any authed user, incl. admin) ============
class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str

@api_router.post("/auth/change-password")
async def change_password(body: ChangePasswordIn, user: User = Depends(get_current_user)):
    if len(body.new_password) < 6:
        raise HTTPException(400, "New password must be at least 6 characters")
    doc = await db.users.find_one({"user_id": user.user_id})
    if not doc or not verify_password(body.current_password, doc.get("password", "")):
        raise HTTPException(401, "Current password is incorrect")
    await db.users.update_one(
        {"user_id": user.user_id},
        {"$set": {"password": hash_password(body.new_password)}}
    )
    return {"ok": True}


# ============ ADMIN ENDPOINTS ============
class AdminCreateUserIn(BaseModel):
    email: EmailStr
    password: str
    name: str
    role: str  # customer | staff  (admin can only be seeded)
    service_id: Optional[str] = None
    phone: str = ""
    address: str = ""
    staff_role: str = "owner"  # owner | assistant

class AdminUpdateUserIn(BaseModel):
    name: Optional[str] = None
    email: Optional[EmailStr] = None
    role: Optional[str] = None
    service_id: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    photo: Optional[str] = None
    staff_role: Optional[str] = None  # owner | assistant

class AdminSetPasswordIn(BaseModel):
    new_password: str

class CategoryIn(BaseModel):
    slug: str
    label: str
    icon: str = "apps-outline"


@api_router.get("/admin/stats")
async def admin_stats(user: User = Depends(require_admin)):
    total_customers = await db.users.count_documents({"role": "customer"})
    total_clients = await db.users.count_documents({"role": "staff"})
    total_admins = await db.users.count_documents({"role": "admin"})
    total_services = await db.services.count_documents({})
    total_appointments = await db.appointments.count_documents({})

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    today_appts = await db.appointments.count_documents({"scheduled_date": today})
    today_done = await db.appointments.count_documents({"scheduled_date": today, "status": "done"})
    today_cancel = await db.appointments.count_documents({"scheduled_date": today, "status": "cancelled"})

    # Top clients by total appointments
    pipeline = [
        {"$group": {"_id": "$service_id", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 5},
    ]
    top_raw = await db.appointments.aggregate(pipeline).to_list(5)
    top_clients = []
    for row in top_raw:
        svc = await db.services.find_one({"service_id": row["_id"]}, {"_id": 0, "name": 1, "category": 1})
        top_clients.append({
            "service_id": row["_id"],
            "name": svc.get("name") if svc else "Unknown",
            "category": svc.get("category") if svc else "",
            "count": row["count"],
        })

    return {
        "users": {"customers": total_customers, "clients": total_clients, "admins": total_admins},
        "services": total_services,
        "appointments": {"total": total_appointments, "today": today_appts, "today_done": today_done, "today_cancelled": today_cancel},
        "top_clients": top_clients,
    }


@api_router.get("/admin/users")
async def admin_list_users(role: Optional[str] = None, q: Optional[str] = None,
                          user: User = Depends(require_admin)):
    filt: Dict = {}
    if role:
        filt["role"] = role
    if q:
        filt["$or"] = [
            {"email": {"$regex": q, "$options": "i"}},
            {"name": {"$regex": q, "$options": "i"}},
            {"phone": {"$regex": q, "$options": "i"}},
        ]
    docs = await db.users.find(filt, {"_id": 0, "password": 0}).sort("created_at", -1).to_list(1000)
    # Attach appointment counts + linked service name when present
    for d in docs:
        d["appointment_count"] = await db.appointments.count_documents({"user_id": d["user_id"]})
        if d.get("service_id"):
            svc = await db.services.find_one({"service_id": d["service_id"]}, {"_id": 0, "name": 1, "category": 1})
            d["service_name"] = svc.get("name") if svc else None
            d["service_category"] = svc.get("category") if svc else None
    return docs


@api_router.post("/admin/users")
async def admin_create_user(body: AdminCreateUserIn, user: User = Depends(require_admin)):
    if body.role not in ("customer", "staff"):
        raise HTTPException(400, "Admin can create only customer or staff roles")
    if len(body.password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    existing = await db.users.find_one({"email": body.email.lower()})
    if existing:
        raise HTTPException(400, "Email already registered")
    user_id = f"user_{uuid.uuid4().hex[:12]}"
    doc = {
        "user_id": user_id,
        "email": body.email.lower(),
        "name": body.name,
        "role": body.role,
        "service_id": body.service_id,
        "phone": body.phone,
        "address": body.address,
        "photo": "",
        "staff_role": body.staff_role if body.role == "staff" else "owner",
        "password": hash_password(body.password),
        "created_at": datetime.now(timezone.utc),
    }
    await db.users.insert_one(doc)
    doc.pop("password", None)
    doc.pop("_id", None)
    return doc


@api_router.patch("/admin/users/{user_id}")
async def admin_update_user(user_id: str, body: AdminUpdateUserIn, user: User = Depends(require_admin)):
    target = await db.users.find_one({"user_id": user_id})
    if not target:
        raise HTTPException(404, "User not found")
    # Never allow elevating/demoting admins via this endpoint, nor changing another admin.
    if target["role"] == "admin" and user.user_id != user_id:
        raise HTTPException(403, "Cannot modify another admin")
    updates: Dict = {k: v for k, v in body.dict(exclude_unset=True).items() if v is not None}
    if "role" in updates and updates["role"] not in ("customer", "staff"):
        raise HTTPException(400, "Role must be customer or staff")
    if "email" in updates:
        updates["email"] = updates["email"].lower()
        clash = await db.users.find_one({"email": updates["email"], "user_id": {"$ne": user_id}})
        if clash:
            raise HTTPException(400, "Email already in use")
    if updates:
        await db.users.update_one({"user_id": user_id}, {"$set": updates})
    doc = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password": 0})
    return doc


@api_router.post("/admin/users/{user_id}/set-password")
async def admin_set_password(user_id: str, body: AdminSetPasswordIn, user: User = Depends(require_admin)):
    if len(body.new_password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    target = await db.users.find_one({"user_id": user_id})
    if not target:
        raise HTTPException(404, "User not found")
    if target["role"] == "admin" and user.user_id != user_id:
        raise HTTPException(403, "Cannot reset password of another admin")
    await db.users.update_one({"user_id": user_id}, {"$set": {"password": hash_password(body.new_password)}})
    return {"ok": True}


@api_router.delete("/admin/users/{user_id}")
async def admin_delete_user(user_id: str, user: User = Depends(require_admin)):
    target = await db.users.find_one({"user_id": user_id})
    if not target:
        raise HTTPException(404, "User not found")
    if target["role"] == "admin":
        raise HTTPException(403, "Admin accounts cannot be deleted")
    await db.users.delete_one({"user_id": user_id})
    # Cancel active appointments for this user
    await db.appointments.update_many(
        {"user_id": user_id, "status": {"$in": ["waiting", "serving"]}},
        {"$set": {"status": "cancelled", "cancellation_reason": "Account removed by admin"}},
    )
    return {"ok": True}


@api_router.get("/admin/appointments")
async def admin_list_appointments(status: Optional[str] = None, service_id: Optional[str] = None,
                                 date: Optional[str] = None, date_from: Optional[str] = None,
                                 date_to: Optional[str] = None, user_id: Optional[str] = None,
                                 limit: int = 500, user: User = Depends(require_admin)):
    filt: Dict = {}
    if status:
        filt["status"] = status
    if service_id:
        filt["service_id"] = service_id
    if user_id:
        filt["user_id"] = user_id
    if date:
        filt["scheduled_date"] = date
    elif date_from or date_to:
        rng: Dict = {}
        if date_from: rng["$gte"] = date_from
        if date_to: rng["$lte"] = date_to
        filt["scheduled_date"] = rng
    docs = await db.appointments.find(filt, {"_id": 0}).sort("created_at", -1).limit(min(limit, 1000)).to_list(min(limit, 1000))
    # Enrich with service name + user name
    for a in docs:
        svc = await db.services.find_one({"service_id": a["service_id"]}, {"_id": 0, "name": 1, "category": 1})
        a["service_name"] = svc.get("name") if svc else "Unknown"
        a["service_category"] = svc.get("category") if svc else ""
        if a.get("user_id") and not str(a["user_id"]).startswith("walkin_"):
            u = await db.users.find_one({"user_id": a["user_id"]}, {"_id": 0, "name": 1, "email": 1, "phone": 1})
            if u:
                a["user_name"] = u.get("name")
                a["user_email"] = u.get("email")
                a["user_phone"] = u.get("phone")
    return docs


@api_router.get("/admin/clients/{service_id}/overview")
async def admin_client_overview(service_id: str, user: User = Depends(require_admin)):
    """Rich overview of one client: service meta + all-time + today stats + pending queue."""
    svc = await db.services.find_one({"service_id": service_id}, {"_id": 0})
    if not svc:
        raise HTTPException(404, "Service not found")
    owner = await db.users.find_one({"service_id": service_id, "role": "staff"}, {"_id": 0, "password": 0})
    total_appts = await db.appointments.count_documents({"service_id": service_id})
    total_done = await db.appointments.count_documents({"service_id": service_id, "status": "done"})
    total_cancel = await db.appointments.count_documents({"service_id": service_id, "status": "cancelled"})
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    today_appts = await db.appointments.count_documents({"service_id": service_id, "scheduled_date": today})
    today_done = await db.appointments.count_documents({"service_id": service_id, "scheduled_date": today, "status": "done"})
    today_cancel = await db.appointments.count_documents({"service_id": service_id, "scheduled_date": today, "status": "cancelled"})
    live_queue = await db.appointments.count_documents({"service_id": service_id, "status": {"$in": ["waiting", "serving"]}})
    # Unique customers
    uniq = await db.appointments.distinct("user_id", {"service_id": service_id})
    return {
        "service": svc,
        "owner": owner,
        "totals": {"appointments": total_appts, "done": total_done, "cancelled": total_cancel, "unique_customers": len(uniq), "live_queue": live_queue},
        "today": {"booked": today_appts, "done": today_done, "cancelled": today_cancel},
    }


@api_router.get("/admin/clients/{service_id}/timeline")
async def admin_client_timeline(service_id: str, days: int = 30, user: User = Depends(require_admin)):
    """Daily timeline for a client for the last N days (default 30).
    Returns [{date, booked, done, cancelled}]."""
    svc = await db.services.find_one({"service_id": service_id}, {"_id": 0})
    if not svc:
        raise HTTPException(404, "Service not found")
    days = max(1, min(days, 180))
    today = datetime.now(timezone.utc).date()
    dates = [(today - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(days - 1, -1, -1)]
    # Aggregate in one pipeline
    pipeline = [
        {"$match": {"service_id": service_id, "scheduled_date": {"$in": dates}}},
        {"$group": {
            "_id": {"date": "$scheduled_date", "status": "$status"},
            "count": {"$sum": 1},
        }},
    ]
    raw = await db.appointments.aggregate(pipeline).to_list(1000)
    buckets: Dict[str, Dict[str, int]] = {d: {"booked": 0, "done": 0, "cancelled": 0} for d in dates}
    for row in raw:
        d = row["_id"]["date"]
        st = row["_id"]["status"]
        if d not in buckets:
            continue
        buckets[d]["booked"] += row["count"]
        if st == "done":
            buckets[d]["done"] += row["count"]
        if st == "cancelled":
            buckets[d]["cancelled"] += row["count"]
    return [{"date": d, **buckets[d]} for d in dates]


@api_router.get("/admin/customers/{user_id}/overview")
async def admin_customer_overview(user_id: str, user: User = Depends(require_admin)):
    """Admin drill-down of a specific customer: profile + their appointments split by status."""
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password": 0})
    if not target:
        raise HTTPException(404, "User not found")

    # All their appointments (newest first)
    appts = await db.appointments.find(
        {"user_id": user_id}, {"_id": 0}
    ).sort("booked_at", -1).to_list(1000)

    # Enrich with service name + category
    svc_cache: Dict[str, Dict] = {}
    for a in appts:
        sid = a.get("service_id")
        if sid and sid not in svc_cache:
            s = await db.services.find_one({"service_id": sid}, {"_id": 0, "name": 1, "category": 1, "provider_name": 1})
            svc_cache[sid] = s or {}
        s = svc_cache.get(sid, {})
        a["service_name"] = s.get("name", "Unknown service")
        a["service_category"] = s.get("category", "")
        a["provider_name"] = s.get("provider_name", "")

    # Bucket by state
    active = [a for a in appts if a.get("status") in ("waiting", "serving", "scheduled")]
    completed = [a for a in appts if a.get("status") == "done"]
    cancelled = [a for a in appts if a.get("status") == "cancelled"]
    skipped = [a for a in appts if a.get("status") == "skipped"]

    return {
        "user": target,
        "totals": {
            "all": len(appts),
            "active": len(active),
            "completed": len(completed),
            "cancelled": len(cancelled),
            "skipped": len(skipped),
        },
        "active": active,
        "completed": completed,
        "cancelled": cancelled,
        "skipped": skipped,
    }


@api_router.get("/admin/clients/live")
async def admin_clients_live(user: User = Depends(require_admin)):
    """Live ops dashboard across ALL clients. Returns one row per service with
    current status (open/paused/offline), now-serving token, queue length and today's stats.
    """
    services = await db.services.find({}, {"_id": 0}).to_list(500)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    rows: List[Dict] = []
    for s in services:
        sid = s.get("service_id")
        if not sid:
            continue
        owner = await db.users.find_one(
            {"service_id": sid, "role": "staff", "staff_role": {"$ne": "assistant"}},
            {"_id": 0, "name": 1, "email": 1, "phone": 1},
        )
        # Live queue
        live_q = await db.appointments.count_documents(
            {"service_id": sid, "status": {"$in": ["waiting", "serving"]}}
        )
        serving = await db.appointments.find_one(
            {"service_id": sid, "status": "serving"}, {"_id": 0, "queue_number": 1, "user_name": 1}
        )
        # Today stats
        t_booked = await db.appointments.count_documents({"service_id": sid, "scheduled_date": today})
        t_done = await db.appointments.count_documents(
            {"service_id": sid, "scheduled_date": today, "status": "done"}
        )
        t_cancel = await db.appointments.count_documents(
            {"service_id": sid, "scheduled_date": today, "status": "cancelled"}
        )
        rows.append({
            "service_id": sid,
            "name": s.get("name"),
            "category": s.get("category"),
            "status": s.get("status", "running"),
            "provider_name": s.get("provider_name", ""),
            "location": s.get("location", ""),
            "client_code": s.get("client_code", ""),
            "avg_minutes_per_person": s.get("avg_minutes_per_person", 15),
            "owner": owner or {},
            "live_queue": live_q,
            "now_serving": serving.get("queue_number") if serving else None,
            "now_serving_name": serving.get("user_name") if serving else None,
            "today": {"booked": t_booked, "done": t_done, "cancelled": t_cancel},
        })
    # Sort: open first, then paused, then offline; inside each by live_queue desc
    status_rank = {"running": 0, "paused": 1, "closed": 2, "offline": 2}
    rows.sort(key=lambda r: (status_rank.get(r["status"], 3), -r["live_queue"]))
    return {"rows": rows, "as_of": datetime.now(timezone.utc).isoformat()}




# Admin CRUD on categories (affects what clients see in Edit Profile)
@api_router.post("/admin/categories")
async def admin_create_category(body: CategoryIn, user: User = Depends(require_admin)):
    slug = body.slug.lower().strip()
    if not slug:
        raise HTTPException(400, "slug required")
    existing = await db.categories.find_one({"slug": slug})
    if existing:
        raise HTTPException(400, "Category already exists")
    doc = {"slug": slug, "label": body.label, "icon": body.icon, "created_at": datetime.now(timezone.utc)}
    await db.categories.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.delete("/admin/categories/{slug}")
async def admin_delete_category(slug: str, user: User = Depends(require_admin)):
    # Prevent deleting categories that are in use
    in_use = await db.services.count_documents({"category": slug})
    if in_use > 0:
        raise HTTPException(400, f"Cannot delete — {in_use} client(s) still use this category")
    res = await db.categories.delete_one({"slug": slug})
    if res.deleted_count == 0:
        raise HTTPException(404, "Category not found")
    return {"ok": True}


# ============ SUBSCRIPTION MODELS ============
class PlanConfig(BaseModel):
    price: float = 0
    discount_pct: float = 0
    enabled: bool = True

class BankDetails(BaseModel):
    account_holder: str = ""
    account_number: str = ""
    ifsc: str = ""
    bank_name: str = ""
    upi_id: str = ""

class SubscriptionConfig(BaseModel):
    enabled: bool = False  # Master toggle: when False, clients don't see subscription UI
    plans: Dict[str, PlanConfig] = Field(default_factory=lambda: {
        "monthly": PlanConfig(price=499, discount_pct=0, enabled=True),
        "quarterly": PlanConfig(price=1299, discount_pct=10, enabled=True),
        "yearly": PlanConfig(price=4999, discount_pct=20, enabled=True),
    })
    free_trial_days: int = 14
    payment_mode: str = "mock"  # mock | razorpay
    razorpay_key_id: str = ""

class SubscriptionConfigIn(BaseModel):
    enabled: Optional[bool] = None
    plans: Optional[Dict[str, PlanConfig]] = None
    free_trial_days: Optional[int] = None
    payment_mode: Optional[str] = None
    razorpay_key_id: Optional[str] = None

class SubscribeIn(BaseModel):
    plan: str  # monthly | quarterly | yearly
    promo_code: Optional[str] = None

class PromoCodeIn(BaseModel):
    code: str
    discount_pct: float
    valid_until: Optional[str] = None
    max_uses: int = 0  # 0 = unlimited

# ============ SUBSCRIPTION HELPERS ============
PLAN_DAYS = {"monthly": 30, "quarterly": 90, "yearly": 365}

async def get_sub_config() -> Dict:
    doc = await db.subscription_config.find_one({"_id": "singleton"})
    if not doc:
        default = SubscriptionConfig().dict()
        default["_id"] = "singleton"
        await db.subscription_config.insert_one(default)
        doc = default
    doc.pop("_id", None)
    doc.pop("bank_details", None)  # Legacy field — no longer surfaced
    return doc

async def ensure_trial_for_user(user_id: str) -> Dict:
    """Create trial subscription for a staff user if none exists."""
    existing = await db.subscriptions.find_one({"user_id": user_id}, {"_id": 0})
    if existing:
        return existing
    cfg = await get_sub_config()
    trial_days = int(cfg.get("free_trial_days", 14))
    now = datetime.now(timezone.utc)
    sub = {
        "subscription_id": f"sub_{uuid.uuid4().hex[:10]}",
        "user_id": user_id,
        "service_id": None,
        "status": "trial",
        "plan": None,
        "amount_paid": 0,
        "promo_code": "",
        "trial_ends_at": now + timedelta(days=trial_days),
        "started_at": None,
        "expires_at": None,
        "last_payment": None,
        "payment_history": [],
        "created_at": now,
        "updated_at": now,
    }
    await db.subscriptions.insert_one(sub)
    sub.pop("_id", None)
    return sub

def _days_left(dt: Optional[datetime]) -> int:
    if not dt:
        return 0
    if isinstance(dt, str):
        try:
            dt = datetime.fromisoformat(dt.replace("Z", "+00:00"))
        except Exception:
            return 0
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    delta = dt - datetime.now(timezone.utc)
    return max(0, int(delta.total_seconds() // 86400))

async def is_user_subscribed(user_id: str) -> bool:
    """True if trial still running or subscription active.
    If subscription mode is enabled and the user has no record yet, automatically
    grant them a fresh trial (so brand-new clients don't get instantly locked
    when an admin enables subscription mode globally)."""
    cfg = await get_sub_config()
    if not cfg.get("enabled", False):
        return True  # Subscription mode is OFF, all clients have full access
    sub = await db.subscriptions.find_one({"user_id": user_id}, {"_id": 0})
    if not sub:
        # First-touch trial seeding — keeps a freshly-toggled subscription mode
        # from immediately locking out every existing client.
        trial_days = int(cfg.get("free_trial_days") or 14)
        trial_ends = datetime.now(timezone.utc) + timedelta(days=trial_days)
        await db.subscriptions.insert_one({
            "subscription_id": f"sub_{uuid.uuid4().hex[:12]}",
            "user_id": user_id,
            "status": "trial",
            "plan": None,
            "trial_started_at": datetime.now(timezone.utc),
            "trial_ends_at": trial_ends,
            "expires_at": None,
            "created_at": datetime.now(timezone.utc),
        })
        return True
    now = datetime.now(timezone.utc)
    if sub["status"] == "active" and sub.get("expires_at"):
        exp = sub["expires_at"]
        if isinstance(exp, str):
            exp = datetime.fromisoformat(exp.replace("Z", "+00:00"))
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        return exp > now
    if sub["status"] == "trial" and sub.get("trial_ends_at"):
        exp = sub["trial_ends_at"]
        if isinstance(exp, str):
            exp = datetime.fromisoformat(exp.replace("Z", "+00:00"))
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        return exp > now
    return False

async def enforce_client_access(service_id: str) -> None:
    """If service's owner is not subscribed, mark service status=closed."""
    svc = await db.services.find_one({"service_id": service_id}, {"_id": 0, "service_id": 1, "status": 1})
    if not svc:
        return
    owner = await db.users.find_one({"service_id": service_id, "role": "staff"}, {"_id": 0, "user_id": 1})
    if not owner:
        return
    ok = await is_user_subscribed(owner["user_id"])
    if not ok and svc.get("status") != "closed":
        await db.services.update_one({"service_id": service_id}, {"$set": {"status": "closed"}})

def compute_final_price(cfg: Dict, plan: str, promo: Optional[Dict]) -> float:
    plans = cfg.get("plans", {})
    p = plans.get(plan)
    if not p or not p.get("enabled", True):
        raise HTTPException(400, "Plan not available")
    base = float(p["price"])
    disc = float(p.get("discount_pct") or 0)
    price = base * (1 - disc / 100)
    if promo and promo.get("enabled"):
        price = price * (1 - float(promo.get("discount_pct") or 0) / 100)
    return round(max(0.0, price), 2)

# ============ SUBSCRIPTION ROUTES ============
@api_router.get("/subscription/config")
async def public_sub_config(user: User = Depends(get_current_user)):
    """Clients / staff read subscription config. Hides razorpay secret."""
    cfg = await get_sub_config()
    cfg.pop("razorpay_key_id", None)  # only admin sees key id for now
    return cfg

@api_router.get("/subscription/mine")
async def my_subscription(user: User = Depends(get_current_user)):
    if user.role != "staff":
        return {"applicable": False}
    sub = await ensure_trial_for_user(user.user_id)
    cfg = await get_sub_config()
    status = sub["status"]
    # Auto-expire
    if status == "trial":
        t = sub.get("trial_ends_at")
        if t and _days_left(t) == 0:
            # check if actually past
            exp = t
            if isinstance(exp, str):
                exp = datetime.fromisoformat(exp.replace("Z", "+00:00"))
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp < datetime.now(timezone.utc):
                status = "expired"
                await db.subscriptions.update_one({"subscription_id": sub["subscription_id"]}, {"$set": {"status": "expired"}})
    elif status == "active":
        e = sub.get("expires_at")
        if e and _days_left(e) == 0:
            exp = e
            if isinstance(exp, str):
                exp = datetime.fromisoformat(exp.replace("Z", "+00:00"))
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp < datetime.now(timezone.utc):
                status = "expired"
                await db.subscriptions.update_one({"subscription_id": sub["subscription_id"]}, {"$set": {"status": "expired"}})
    # If expired, close the service
    if status == "expired" and user.service_id:
        await db.services.update_one({"service_id": user.service_id}, {"$set": {"status": "closed"}})
    days_left = 0
    if status == "trial":
        days_left = _days_left(sub.get("trial_ends_at"))
    elif status == "active":
        days_left = _days_left(sub.get("expires_at"))
    return {
        "applicable": True,
        "enabled": cfg.get("enabled", False),
        "subscription": {**sub, "status": status, "days_left": days_left},
        "plans": cfg.get("plans", {}),
        "free_trial_days": cfg.get("free_trial_days", 14),
        "payment_mode": cfg.get("payment_mode", "mock"),
    }

@api_router.post("/subscription/subscribe")
async def subscribe(body: SubscribeIn, user: User = Depends(get_current_user)):
    if user.role != "staff":
        raise HTTPException(403, "Only clients can subscribe")
    if body.plan not in PLAN_DAYS:
        raise HTTPException(400, "Invalid plan")
    cfg = await get_sub_config()
    if not cfg.get("enabled"):
        raise HTTPException(400, "Subscription not active yet")
    promo = None
    if body.promo_code:
        promo = await db.promo_codes.find_one({"code": body.promo_code.upper()}, {"_id": 0})
        if not promo or not promo.get("enabled"):
            raise HTTPException(400, "Invalid promo code")
        if promo.get("max_uses", 0) and promo.get("uses_count", 0) >= promo["max_uses"]:
            raise HTTPException(400, "Promo code limit reached")
    amount = compute_final_price(cfg, body.plan, promo)
    now = datetime.now(timezone.utc)
    # If user is already active, stack new period onto remaining time instead of resetting
    existing = await db.subscriptions.find_one({"user_id": user.user_id}, {"_id": 0})
    base_start = now
    if existing and existing.get("status") == "active" and existing.get("expires_at"):
        cur_exp = existing["expires_at"]
        if isinstance(cur_exp, str):
            cur_exp = datetime.fromisoformat(cur_exp.replace("Z", "+00:00"))
        if cur_exp.tzinfo is None:
            cur_exp = cur_exp.replace(tzinfo=timezone.utc)
        if cur_exp > now:
            base_start = cur_exp
    expires = base_start + timedelta(days=PLAN_DAYS[body.plan])
    payment = {
        "amount": amount,
        "plan": body.plan,
        "promo_code": body.promo_code or "",
        "method": cfg.get("payment_mode", "mock"),
        "reference": f"mock_{uuid.uuid4().hex[:10]}",
        "status": "success",
        "paid_at": now,
    }
    await ensure_trial_for_user(user.user_id)
    await db.subscriptions.update_one(
        {"user_id": user.user_id},
        {"$set": {
            "status": "active",
            "plan": body.plan,
            "amount_paid": amount,
            "promo_code": body.promo_code or "",
            "started_at": now,
            "expires_at": expires,
            "last_payment": payment,
            "updated_at": now,
        }, "$push": {"payment_history": payment}},
    )
    if promo and promo.get("max_uses", 0):
        await db.promo_codes.update_one({"code": promo["code"]}, {"$inc": {"uses_count": 1}})
    # Re-open service if was closed due to expiry
    if user.service_id:
        await db.services.update_one({"service_id": user.service_id}, {"$set": {"status": "running"}})
    return {"ok": True, "payment": payment, "expires_at": expires}

@api_router.post("/subscription/validate-promo")
async def validate_promo(body: Dict, user: User = Depends(get_current_user)):
    code = str(body.get("code", "")).upper()
    plan = body.get("plan", "monthly")
    promo = await db.promo_codes.find_one({"code": code}, {"_id": 0})
    if not promo or not promo.get("enabled"):
        raise HTTPException(400, "Invalid promo code")
    cfg = await get_sub_config()
    final = compute_final_price(cfg, plan, promo)
    return {"valid": True, "promo": promo, "final_price": final}

# ============ ADMIN SUBSCRIPTION ROUTES ============
@api_router.get("/admin/subscription/config")
async def admin_sub_config_get(user: User = Depends(require_admin)):
    return await get_sub_config()

@api_router.put("/admin/subscription/config")
async def admin_sub_config_update(body: SubscriptionConfigIn, user: User = Depends(require_admin)):
    update = {k: v for k, v in body.dict(exclude_unset=True).items() if v is not None}
    if update:
        await db.subscription_config.update_one(
            {"_id": "singleton"},
            {"$set": update},
            upsert=True,
        )
    return await get_sub_config()

@api_router.get("/admin/subscriptions")
async def admin_list_subs(user: User = Depends(require_admin)):
    subs = await db.subscriptions.find({}, {"_id": 0}).sort("updated_at", -1).to_list(1000)
    # Enrich with user name + service name
    for s in subs:
        u = await db.users.find_one({"user_id": s["user_id"]}, {"_id": 0, "name": 1, "email": 1, "service_id": 1})
        if u:
            s["user_name"] = u.get("name")
            s["user_email"] = u.get("email")
            if u.get("service_id"):
                svc = await db.services.find_one({"service_id": u["service_id"]}, {"_id": 0, "name": 1})
                s["service_name"] = svc.get("name") if svc else None
        # Compute days left
        if s["status"] == "trial":
            s["days_left"] = _days_left(s.get("trial_ends_at"))
        elif s["status"] == "active":
            s["days_left"] = _days_left(s.get("expires_at"))
        else:
            s["days_left"] = 0
    return subs

@api_router.post("/admin/subscriptions/{sub_id}/extend")
async def admin_extend_sub(sub_id: str, body: Dict, user: User = Depends(require_admin)):
    days = int(body.get("days", 7))
    sub = await db.subscriptions.find_one({"subscription_id": sub_id}, {"_id": 0})
    if not sub:
        raise HTTPException(404, "Not found")
    now = datetime.now(timezone.utc)
    if sub["status"] == "trial":
        cur = sub.get("trial_ends_at")
        if isinstance(cur, str):
            cur = datetime.fromisoformat(cur.replace("Z", "+00:00"))
        if not cur or cur.tzinfo is None:
            cur = (cur or now).replace(tzinfo=timezone.utc) if cur else now
        new_trial = (cur if cur > now else now) + timedelta(days=days)
        await db.subscriptions.update_one({"subscription_id": sub_id}, {"$set": {"trial_ends_at": new_trial, "updated_at": now}})
    else:
        cur = sub.get("expires_at")
        if isinstance(cur, str):
            cur = datetime.fromisoformat(cur.replace("Z", "+00:00"))
        if not cur or cur.tzinfo is None:
            cur = (cur or now).replace(tzinfo=timezone.utc) if cur else now
        new_exp = (cur if cur > now else now) + timedelta(days=days)
        await db.subscriptions.update_one({"subscription_id": sub_id}, {"$set": {"expires_at": new_exp, "status": "active", "updated_at": now}})
    return {"ok": True}

# ============ ADMIN PROMO CODES ============
@api_router.get("/admin/promos")
async def list_promos(user: User = Depends(require_admin)):
    return await db.promo_codes.find({}, {"_id": 0}).sort("created_at", -1).to_list(200)

@api_router.post("/admin/promos")
async def create_promo(body: PromoCodeIn, user: User = Depends(require_admin)):
    code = body.code.upper().strip()
    if not code:
        raise HTTPException(400, "code required")
    existing = await db.promo_codes.find_one({"code": code})
    if existing:
        raise HTTPException(400, "Code already exists")
    doc = {
        "code": code,
        "discount_pct": float(body.discount_pct),
        "valid_until": body.valid_until,
        "max_uses": int(body.max_uses or 0),
        "uses_count": 0,
        "enabled": True,
        "created_at": datetime.now(timezone.utc),
    }
    await db.promo_codes.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api_router.delete("/admin/promos/{code}")
async def delete_promo(code: str, user: User = Depends(require_admin)):
    res = await db.promo_codes.delete_one({"code": code.upper()})
    if res.deleted_count == 0:
        raise HTTPException(404, "Not found")
    return {"ok": True}



@api_router.get("/")
async def root():
    return {"app": "QueueLive API", "status": "running"}

# ============ DOCTOR/OWNER ANALYTICS ============
@api_router.get("/staff/analytics")
async def staff_analytics(days: int = 14, user: User = Depends(require_owner_only)):
    """Rich analytics for the doctor on their own service."""
    if user.role == "admin":
        # Admin may pass ?service_id=... but for now we require the caller to be an owner
        return {"error": "admin should use /admin/clients/{id}/overview"}
    service_id = user.service_id
    if not service_id:
        return {"daily": [], "by_status": {}, "hour_heatmap": {}, "top_customers": [], "cancel_reasons": [], "totals": {}}
    today = datetime.now(timezone.utc).date()
    start = today - timedelta(days=days - 1)

    # Load last N days of appointments
    appts = await db.appointments.find(
        {"service_id": service_id, "booked_at": {"$gte": datetime(start.year, start.month, start.day, tzinfo=timezone.utc)}},
        {"_id": 0},
    ).to_list(10000)

    # Daily bucket
    daily: Dict[str, Dict[str, int]] = {}
    for i in range(days):
        d = (start + timedelta(days=i)).isoformat()
        daily[d] = {"date": d, "booked": 0, "completed": 0, "cancelled": 0, "skipped": 0}
    by_status: Dict[str, int] = {}
    hour_heatmap: Dict[int, int] = {h: 0 for h in range(24)}
    top_customers: Dict[str, Dict] = {}
    cancel_reasons: Dict[str, int] = {}
    for a in appts:
        dkey = (a["booked_at"].date() if hasattr(a.get("booked_at"), "date") else today).isoformat()
        if dkey not in daily:
            continue
        daily[dkey]["booked"] += 1
        status = a.get("status", "waiting")
        by_status[status] = by_status.get(status, 0) + 1
        if status == "done":
            daily[dkey]["completed"] += 1
        elif status == "cancelled":
            daily[dkey]["cancelled"] += 1
            r = (a.get("cancellation_reason") or "—").strip() or "—"
            cancel_reasons[r] = cancel_reasons.get(r, 0) + 1
        elif status == "skipped":
            daily[dkey]["skipped"] += 1
        # Hour heatmap
        sch_t = a.get("scheduled_time")
        try:
            if sch_t:
                h = int(str(sch_t).split(":")[0])
                hour_heatmap[h] = hour_heatmap.get(h, 0) + 1
        except Exception:
            pass
        # Top customers
        uid = a.get("user_id")
        if uid and not str(uid).startswith("walkin_"):
            if uid not in top_customers:
                top_customers[uid] = {"user_id": uid, "name": a.get("user_name", "—"), "count": 0}
            top_customers[uid]["count"] += 1
    top_list = sorted(top_customers.values(), key=lambda x: x["count"], reverse=True)[:5]
    totals = {
        "booked": len(appts),
        "completed": by_status.get("done", 0),
        "cancelled": by_status.get("cancelled", 0),
        "skipped": by_status.get("skipped", 0),
        "pending": by_status.get("waiting", 0) + by_status.get("scheduled", 0) + by_status.get("serving", 0),
    }
    return {
        "days": days,
        "daily": list(daily.values()),
        "by_status": by_status,
        "hour_heatmap": hour_heatmap,
        "top_customers": top_list,
        "cancel_reasons": [{"reason": r, "count": c} for r, c in sorted(cancel_reasons.items(), key=lambda x: -x[1])][:5],
        "totals": totals,
    }

# ============ DOCTOR-MANAGED ASSISTANTS ============
class AssistantCreateIn(BaseModel):
    name: str
    email: str
    password: str
    phone: Optional[str] = None

@api_router.get("/staff/assistants")
async def list_assistants(user: User = Depends(require_owner_only)):
    if user.role == "admin":
        return []
    if not user.service_id:
        return []
    docs = await db.users.find(
        {"role": "staff", "staff_role": "assistant", "service_id": user.service_id},
        {"_id": 0, "password": 0},
    ).sort("created_at", -1).to_list(100)
    return docs

@api_router.post("/staff/assistants")
async def create_assistant(body: AssistantCreateIn, user: User = Depends(require_owner_only)):
    if user.role == "admin":
        raise HTTPException(400, "Admins should use the admin users endpoint")
    if not user.service_id:
        raise HTTPException(400, "No service associated with this doctor")
    email = body.email.strip().lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(400, "Email already registered")
    doc = {
        "user_id": f"user_{uuid.uuid4().hex[:10]}",
        "name": body.name.strip(),
        "email": email,
        "phone": body.phone,
        "password": hash_password(body.password),
        "role": "staff",
        "staff_role": "assistant",
        "service_id": user.service_id,
        "created_at": datetime.now(timezone.utc),
    }
    await db.users.insert_one(doc)
    doc.pop("_id", None)
    doc.pop("password", None)
    return doc

@api_router.delete("/staff/assistants/{user_id}")
async def delete_assistant(user_id: str, user: User = Depends(require_owner_only)):
    if user.role == "admin":
        raise HTTPException(400, "Admins should use the admin users endpoint")
    # Confirm target is assistant under doctor's service
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0, "role": 1, "staff_role": 1, "service_id": 1})
    if not target:
        raise HTTPException(404, "Not found")
    if target.get("role") != "staff" or target.get("staff_role") != "assistant" or target.get("service_id") != user.service_id:
        raise HTTPException(403, "Can only delete your own assistants")
    await db.users.delete_one({"user_id": user_id})
    return {"ok": True}

@api_router.get("/staff/activity")
async def staff_activity(limit: int = 100, user: User = Depends(require_owner_only)):
    """Doctor audits assistant activity (logins, operations). Returns recent events."""
    if user.role == "admin" or not user.service_id:
        return {"events": [], "assistants": []}
    assistants = await db.users.find(
        {"role": "staff", "staff_role": "assistant", "service_id": user.service_id},
        {"_id": 0, "user_id": 1, "name": 1, "email": 1},
    ).to_list(100)
    assistant_ids = [a["user_id"] for a in assistants]
    if not assistant_ids:
        return {"events": [], "assistants": assistants}
    events = await db.activity_log.find(
        {"user_id": {"$in": assistant_ids}, "service_id": user.service_id},
        {"_id": 0},
    ).sort("created_at", -1).limit(int(limit)).to_list(int(limit))
    return {"events": events, "assistants": assistants}

@api_router.get("/categories/top")
async def top_per_category(user: User = Depends(get_current_user)):
    """Return the most-popular service per category (by total appointments)."""
    cats = await db.services.distinct("category")
    out: List[Dict] = []
    for cat in cats:
        if not cat:
            continue
        pipeline = [
            {"$match": {"category": cat}},
            {"$lookup": {"from": "appointments", "localField": "service_id", "foreignField": "service_id", "as": "appts"}},
            {"$project": {
                "_id": 0, "service_id": 1, "name": 1, "category": 1, "image_url": 1,
                "provider_name": 1, "location": 1, "status": 1,
                "total_bookings": {"$size": "$appts"},
            }},
            {"$sort": {"total_bookings": -1, "name": 1}},
            {"$limit": 1},
        ]
        res = await db.services.aggregate(pipeline).to_list(1)
        if res:
            out.append(res[0])
    # sort alphabetically by category for stability
    out.sort(key=lambda x: x.get("category", ""))
    return out

# ============ NOTIFICATION ROUTES ============
@api_router.get("/notifications")
async def list_notifications(unread_only: bool = False, user: User = Depends(get_current_user)):
    q: Dict = {"user_id": user.user_id}
    if unread_only:
        q["read"] = False
    docs = await db.notifications.find(q, {"_id": 0}).sort("created_at", -1).limit(100).to_list(100)
    unread = await db.notifications.count_documents({"user_id": user.user_id, "read": False})
    return {"notifications": docs, "unread_count": unread}

@api_router.post("/notifications/{ntf_id}/read")
async def mark_read(ntf_id: str, user: User = Depends(get_current_user)):
    await db.notifications.update_one({"notification_id": ntf_id, "user_id": user.user_id}, {"$set": {"read": True}})
    return {"ok": True}

@api_router.post("/notifications/read-all")
async def mark_all_read(user: User = Depends(get_current_user)):
    await db.notifications.update_many({"user_id": user.user_id, "read": False}, {"$set": {"read": True}})
    return {"ok": True}

@api_router.delete("/notifications/{ntf_id}")
async def delete_notification(ntf_id: str, user: User = Depends(get_current_user)):
    await db.notifications.delete_one({"notification_id": ntf_id, "user_id": user.user_id})
    return {"ok": True}

@api_router.websocket("/ws/notifications")
async def ws_notifications(websocket: WebSocket, token: Optional[str] = None):
    # Auth via query param since WS can't use OAuth2 Bearer easily
    if not token:
        await websocket.close(code=1008)
        return
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
        user_id = payload.get("sub")
        if not user_id:
            await websocket.close(code=1008)
            return
    except JWTError:
        await websocket.close(code=1008)
        return
    await user_ws.connect(user_id, websocket)
    try:
        # send current unread count on connect
        unread = await db.notifications.count_documents({"user_id": user_id, "read": False})
        await websocket.send_text(json.dumps({"type": "hello", "unread_count": unread}))
        while True:
            await websocket.receive_text()  # ping keeper
    except WebSocketDisconnect:
        await user_ws.disconnect(user_id, websocket)
    except Exception:
        await user_ws.disconnect(user_id, websocket)

# ============ ADMIN BROADCAST ============
class BroadcastIn(BaseModel):
    role: str  # customer | staff | all
    title: str
    message: str

@api_router.post("/admin/broadcast")
async def admin_broadcast(body: BroadcastIn, user: User = Depends(require_admin)):
    q: Dict = {}
    if body.role != "all":
        q["role"] = body.role
    users = await db.users.find(q, {"_id": 0, "user_id": 1, "email": 1}).to_list(10000)
    sent = 0
    for u in users:
        try:
            await create_notification(u["user_id"], "broadcast", body.title, body.message, {"from": "admin"})
            sent += 1
        except Exception:
            pass
    return {"ok": True, "sent": sent}

# ============ GROWTH ANALYTICS ============
@api_router.get("/admin/analytics/growth")
async def admin_growth(granularity: str = "day", days: int = 30,
                        user: User = Depends(require_admin)):
    """Returns new-customer / new-client growth buckets.
    granularity: day | month | year. days: window for 'day' (default 30).
    For month → last 12 months, for year → last 5 years.
    """
    now = datetime.now(timezone.utc)
    buckets: List[str] = []
    if granularity == "day":
        for i in range(days - 1, -1, -1):
            d = now - timedelta(days=i)
            buckets.append(d.strftime("%Y-%m-%d"))
        fmt = "%Y-%m-%d"
    elif granularity == "month":
        for i in range(11, -1, -1):
            y = now.year
            m = now.month - i
            while m <= 0:
                m += 12
                y -= 1
            buckets.append(f"{y:04d}-{m:02d}")
        fmt = "%Y-%m"
    else:  # year
        for i in range(4, -1, -1):
            buckets.append(str(now.year - i))
        fmt = "%Y"

    def _key(dt):
        if not dt:
            return None
        if isinstance(dt, str):
            try:
                dt = datetime.fromisoformat(dt.replace("Z", "+00:00"))
            except Exception:
                return None
        return dt.strftime(fmt)

    customers = await db.users.find({"role": "customer"}, {"_id": 0, "created_at": 1}).to_list(50000)
    clients = await db.users.find({"role": "staff"}, {"_id": 0, "created_at": 1}).to_list(50000)
    appts = await db.appointments.find({}, {"_id": 0, "booked_at": 1, "status": 1}).to_list(50000)

    cust_b = {k: 0 for k in buckets}
    clnt_b = {k: 0 for k in buckets}
    appt_b = {k: 0 for k in buckets}
    done_b = {k: 0 for k in buckets}
    cncl_b = {k: 0 for k in buckets}
    for u in customers:
        k = _key(u.get("created_at"))
        if k in cust_b:
            cust_b[k] += 1
    for u in clients:
        k = _key(u.get("created_at"))
        if k in clnt_b:
            clnt_b[k] += 1
    for a in appts:
        k = _key(a.get("booked_at"))
        if k in appt_b:
            appt_b[k] += 1
            if a.get("status") == "done":
                done_b[k] += 1
            elif a.get("status") == "cancelled":
                cncl_b[k] += 1

    return {
        "granularity": granularity,
        "buckets": buckets,
        "new_customers": [cust_b[k] for k in buckets],
        "new_clients": [clnt_b[k] for k in buckets],
        "appointments": [appt_b[k] for k in buckets],
        "completed": [done_b[k] for k in buckets],
        "cancelled": [cncl_b[k] for k in buckets],
        "totals": {
            "customers": sum(cust_b.values()),
            "clients": sum(clnt_b.values()),
            "appointments": sum(appt_b.values()),
            "completed": sum(done_b.values()),
            "cancelled": sum(cncl_b.values()),
            "all_customers": len(customers),
            "all_clients": len(clients),
        },
    }


# ============ SUBSCRIBED CLIENTS LIST ============
@api_router.get("/admin/subscribed")
async def admin_subscribed(user: User = Depends(require_admin)):
    """All services with subscription info + days-left computed server-side."""
    svcs = await db.services.find({}, {"_id": 0}).to_list(1000)
    rows: List[Dict] = []
    now = datetime.now(timezone.utc)
    for s in svcs:
        sub = s.get("subscription") or {}
        exp = sub.get("expires_at")
        days_left: Optional[int] = None
        if exp:
            try:
                exp_dt = exp if isinstance(exp, datetime) else datetime.fromisoformat(str(exp).replace("Z", "+00:00"))
                if exp_dt.tzinfo is None:
                    exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                days_left = (exp_dt - now).days
            except Exception:
                days_left = None
        owner = await db.users.find_one(
            {"service_id": s.get("service_id"), "role": "staff", "staff_role": {"$ne": "assistant"}},
            {"_id": 0, "name": 1, "email": 1, "phone": 1, "address": 1},
        )
        rows.append({
            "service_id": s.get("service_id"),
            "name": s.get("name"),
            "category": s.get("category"),
            "provider_name": s.get("provider_name", ""),
            "location": s.get("location", ""),
            "client_code": s.get("client_code", ""),
            "status": sub.get("status", "none"),  # trial | active | cancelled | expired | none
            "plan": sub.get("plan", ""),
            "expires_at": str(exp) if exp else "",
            "days_left": days_left if days_left is not None else "",
            "trial_used": sub.get("trial_used", False),
            "owner_name": (owner or {}).get("name", ""),
            "owner_email": (owner or {}).get("email", ""),
            "owner_phone": (owner or {}).get("phone", ""),
            "owner_address": (owner or {}).get("address", ""),
        })
    rank = {"active": 0, "trial": 1, "expired": 2, "cancelled": 3, "none": 4}
    rows.sort(key=lambda r: (rank.get(r["status"], 99),
                             r["days_left"] if isinstance(r["days_left"], int) else 99999))
    return {"rows": rows, "as_of": now.isoformat()}


# ============ CSV EXPORT ============
def _csv_escape(v) -> str:
    if v is None:
        return ""
    s = str(v)
    if any(c in s for c in [',', '"', '\n']):
        s = '"' + s.replace('"', '""') + '"'
    return s

def _to_csv(rows: List[Dict], cols: List[str]) -> str:
    lines = [",".join(cols)]
    for r in rows:
        lines.append(",".join(_csv_escape(r.get(c)) for c in cols))
    return "\n".join(lines) + "\n"

@api_router.get("/admin/export/{kind}.csv")
async def admin_export_csv(kind: str,
                            granularity: str = "day",
                            days: int = 30,
                            user: User = Depends(require_admin)):
    from fastapi.responses import Response
    if kind == "customers":
        docs = await db.users.find({"role": "customer"}, {"_id": 0, "password": 0}).to_list(10000)
        for d in docs:
            d["appointment_count"] = await db.appointments.count_documents({"user_id": d["user_id"]})
            d["completed_count"] = await db.appointments.count_documents({"user_id": d["user_id"], "status": "done"})
            d["cancelled_count"] = await db.appointments.count_documents({"user_id": d["user_id"], "status": "cancelled"})
        csv_text = _to_csv(docs, [
            "user_id", "name", "email", "phone", "address",
            "appointment_count", "completed_count", "cancelled_count", "created_at",
        ])
    elif kind == "clients":
        docs = await db.users.find({"role": "staff"}, {"_id": 0, "password": 0}).to_list(10000)
        for d in docs:
            svc = await db.services.find_one({"service_id": d.get("service_id")}, {"_id": 0}) if d.get("service_id") else None
            d["service_name"] = svc.get("name") if svc else ""
            d["service_category"] = svc.get("category") if svc else ""
            d["service_location"] = svc.get("location") if svc else ""
            d["service_status"] = svc.get("status") if svc else ""
            sub = (svc or {}).get("subscription") or {}
            d["subscription_status"] = sub.get("status", "none")
            d["subscription_plan"] = sub.get("plan", "")
            d["subscription_expires_at"] = str(sub.get("expires_at", ""))
        csv_text = _to_csv(docs, [
            "user_id", "name", "email", "phone", "address",
            "service_name", "service_category", "service_location", "service_status",
            "staff_role", "subscription_status", "subscription_plan", "subscription_expires_at",
            "created_at",
        ])
    elif kind == "appointments":
        docs = await db.appointments.find({}, {"_id": 0}).sort("booked_at", -1).limit(20000).to_list(20000)
        for a in docs:
            svc = await db.services.find_one({"service_id": a["service_id"]}, {"_id": 0, "name": 1, "category": 1})
            a["service_name"] = svc.get("name") if svc else ""
            a["service_category"] = svc.get("category") if svc else ""
        csv_text = _to_csv(docs, [
            "appointment_id", "service_id", "service_name", "service_category",
            "user_id", "user_name", "user_phone",
            "status", "queue_number", "scheduled_date", "scheduled_time",
            "cancellation_reason", "cancelled_by", "booked_at", "finished_at",
        ])
    elif kind == "subscribed":
        data = await admin_subscribed(user)
        csv_text = _to_csv(data["rows"], [
            "service_id", "name", "category", "provider_name", "location", "client_code",
            "status", "plan", "expires_at", "days_left", "trial_used",
            "owner_name", "owner_email", "owner_phone", "owner_address",
        ])
    elif kind == "growth":
        data = await admin_growth(granularity=granularity, days=days, user=user)
        rows = []
        for i, b in enumerate(data["buckets"]):
            rows.append({
                "bucket": b,
                "new_customers": data["new_customers"][i],
                "new_clients": data["new_clients"][i],
                "appointments": data["appointments"][i],
                "completed": data["completed"][i],
                "cancelled": data["cancelled"][i],
            })
        csv_text = _to_csv(rows, ["bucket", "new_customers", "new_clients", "appointments", "completed", "cancelled"])
    else:
        raise HTTPException(400, "Unknown export kind")
    return Response(content=csv_text, media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{kind}.csv"'})

app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

@app.on_event("startup")
async def on_startup():
    # Auto-seed demo data on startup
    try:
        await seed()
        await ensure_categories_seeded()
        logger.info("Demo data seeded")
    except Exception as e:
        logger.error(f"Seed error: {e}")

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
