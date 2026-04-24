"""Pydantic models for QueueLive / SWIQ backend.

Extracted from server.py to reduce its size. Importing anything from this
module must not introduce side effects — keep it pure schema.
"""
from datetime import datetime
from typing import Dict, List, Optional
import uuid

from pydantic import BaseModel, EmailStr, Field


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


class StatusUpdateIn(BaseModel):
    status: str  # running | paused | closed


def gen_client_code(category: str) -> str:
    prefix = {"clinic": "CLN", "salon": "SLN", "generic": "SRV"}.get(category, "SRV")
    return f"{prefix}{uuid.uuid4().hex[:4].upper()}"
