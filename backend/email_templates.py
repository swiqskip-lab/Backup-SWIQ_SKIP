"""Pure helper functions for formatting times and composing email bodies.

Extracted from server.py. No external state. Safe to import anywhere.
"""
import logging
from typing import Optional, Tuple

logger = logging.getLogger("server")


def send_email_mock(to: str, subject: str, body: str) -> None:
    """Logs a nicely formatted email to the server console.
    Swap with Resend/SendGrid by replacing this function's body."""
    if not to:
        return
    logger.info(
        "\n" + "=" * 68
        + f"\n📧 [MOCK EMAIL]  To: {to}"
        + f"\n    Subject: {subject}"
        + "\n" + "-" * 68
        + f"\n{body}"
        + "\n" + "=" * 68
    )


def to_12h(hhmm: Optional[str]) -> str:
    """Convert 'HH:MM' (24h) → 'h:mm AM/PM'. Safe on None/empty."""
    if not hhmm:
        return ""
    try:
        h, m = hhmm.split(":")
        hi = int(h)
        mi = int(m)
        ampm = "PM" if hi >= 12 else "AM"
        h12 = hi % 12 or 12
        return f"{h12}:{mi:02d} {ampm}"
    except Exception:
        return hhmm


def email_for_booking_customer(name: str, svc: str, date: str, time: str, token: int) -> Tuple[str, str]:
    subject = f"✅ Your appointment is confirmed at {svc}"
    body = (
        f"Hi {name},\n\n"
        f"Your booking is confirmed.\n\n"
        f"  Service : {svc}\n"
        f"  Date    : {date or 'Live queue'}\n"
        f"  Time    : {time or 'As soon as possible'}\n"
        f"  Token # : {token}\n\n"
        f"We'll send a live notification when it's almost your turn.\n— SWIQ"
    )
    return subject, body


def email_for_booking_staff(staff_name: str, cust: str, svc: str, date: str, time: str) -> Tuple[str, str]:
    subject = f"🆕 New booking from {cust}"
    body = (
        f"Hi {staff_name},\n\n"
        f"You have a new appointment at {svc}.\n\n"
        f"  Customer : {cust}\n"
        f"  Date     : {date or 'Live queue'}\n"
        f"  Time     : {time or '—'}\n\n— SWIQ"
    )
    return subject, body


def email_for_cancel(name: str, svc: str, by_who: str, reason: str) -> Tuple[str, str]:
    subject = f"❌ Appointment cancelled at {svc}"
    body = (
        f"Hi {name},\n\n"
        f"Your appointment at {svc} was cancelled by {by_who}.\n"
        f"Reason: {reason or '—'}\n\n"
        f"Feel free to rebook anytime.\n— SWIQ"
    )
    return subject, body


def email_for_reschedule(name: str, svc: str, new_date: str, new_time: str) -> Tuple[str, str]:
    subject = f"📅 Appointment rescheduled at {svc}"
    body = (
        f"Hi {name},\n\n"
        f"Your appointment at {svc} has been moved.\n\n"
        f"  New date : {new_date}\n"
        f"  New time : {new_time}\n\n— SWIQ"
    )
    return subject, body
