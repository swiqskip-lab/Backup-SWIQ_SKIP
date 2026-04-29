// Time-format helpers. All backend times are stored as "HH:MM" in 24-hour.
// Display everywhere should be 12-hour with AM/PM.

export function to12h(time24?: string | null): string {
  if (!time24) return '';
  const m = /^(\d{1,2}):(\d{2})/.exec(time24);
  if (!m) return time24;
  let h = parseInt(m[1], 10);
  const min = m[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${min} ${suffix}`;
}

// Compact variant e.g. 9 AM, 2:30 PM (drop minutes if zero)
export function to12hShort(time24?: string | null): string {
  if (!time24) return '';
  const m = /^(\d{1,2}):(\d{2})/.exec(time24);
  if (!m) return time24 || '';
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return min === 0 ? `${h} ${suffix}` : `${h}:${String(min).padStart(2, '0')} ${suffix}`;
}

// Split a 24h "HH:MM" into components useful for a picker.
export function splitTime(time24?: string | null): { h12: number; min: number; ampm: 'AM' | 'PM' } {
  const m = /^(\d{1,2}):(\d{2})/.exec(time24 || '09:00');
  const h24 = m ? parseInt(m[1], 10) : 9;
  const min = m ? parseInt(m[2], 10) : 0;
  const ampm: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  return { h12, min, ampm };
}

// Compose 24h "HH:MM" from components.
export function composeTime(h12: number, min: number, ampm: 'AM' | 'PM'): string {
  let h24 = h12 % 12;
  if (ampm === 'PM') h24 += 12;
  return `${String(h24).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

// Nice date like "Mon, 23 Jun"
export function prettyDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en', { weekday: 'short', day: '2-digit', month: 'short' });
}

// Build the local-date ISO string (YYYY-MM-DD) using LOCAL time components,
// not UTC. `Date.toISOString()` is in UTC and corrupts the date for any
// non-UTC user (e.g. an IST user at 04:00 AM would get yesterday's date).
export function localIso(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ============ INDIA STANDARD TIME (single source of truth) ============
// The backend defaults to Asia/Kolkata. The frontend uses the same fixed
// timezone so dates stay consistent regardless of where the user's device
// thinks it is (e.g. a customer travelling abroad still sees IST dates).
export const APP_TIMEZONE = 'Asia/Kolkata';

/** Return the IST date components for a given JS Date (server-time-corrected). */
function istParts(d: Date): { y: number; m: number; day: number; hh: number; mm: number } {
  // Intl is the most reliable way to convert to a fixed tz across RN platforms.
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  // en-CA produces "2026-04-30, 14:35"
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    day: Number(parts.day),
    hh: Number(parts.hour),
    mm: Number(parts.minute),
  };
}

/** Return the IST date as YYYY-MM-DD for a given Date. */
export function istIso(d: Date = new Date()): string {
  const p = istParts(d);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Return the IST HH:MM clock for a given Date. */
export function istHHMM(d: Date = new Date()): string {
  const p = istParts(d);
  return `${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}`;
}

// Server-time module-level cache. Refreshed by callers via `refreshServerToday()`.
// Used by the calendar generators so EVERY device shows the same "today" — the
// server's date in IST — instead of the device's local date.
let _serverTodayIso: string | null = null;
let _serverTimeOffsetMs: number | null = null; // serverNow - deviceNow, in ms
let _serverTimezone: string | null = null;

export function getServerTodayIso(): string {
  if (_serverTodayIso) return _serverTodayIso;
  // Fall back to IST-of-device-clock (still correct as long as device clock is right)
  return istIso(new Date());
}

export function getServerTimezone(): string | null {
  return _serverTimezone || APP_TIMEZONE;
}

export function getServerNow(): Date {
  if (_serverTimeOffsetMs == null) return new Date();
  return new Date(Date.now() + _serverTimeOffsetMs);
}

export function getServerNowHHMM(): string {
  return istHHMM(getServerNow());
}

/** Hit /api/server/time and cache results. Call on app start + periodically. */
export async function refreshServerToday(backendBase: string): Promise<void> {
  try {
    const res = await fetch(`${backendBase}/api/server/time?tz=${APP_TIMEZONE}`);
    if (!res.ok) return;
    const j = await res.json();
    const utcStr = j?.utc as string | undefined;
    if (utcStr) {
      const serverMs = Date.parse(utcStr);
      if (!isNaN(serverMs)) _serverTimeOffsetMs = serverMs - Date.now();
    }
    if (typeof j?.today_iso === 'string') _serverTodayIso = j.today_iso;
    if (typeof j?.timezone === 'string') _serverTimezone = j.timezone;
  } catch {
    // network errors are non-fatal — we just continue using device-local IST
  }
}

/** Returns 30 consecutive ISO date strings starting from server's IST "today". */
export function serverNext30Days(): string[] {
  const todayIso = getServerTodayIso();
  const [y, m, d] = todayIso.split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; i < 30; i++) {
    // Build with UTC math then re-format to plain YYYY-MM-DD to avoid local-tz drift
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    out.push(`${yy}-${mm}-${dd}`);
  }
  return out;
}

/** Convenience: return human label for an ISO date string ("WED · 30 APR"). */
export function isoToDateChip(iso: string): { dow: string; day: number; month: string; isToday: boolean } {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  // Use UTC getters because we built the date with UTC components above
  const dow = ['SUN','MON','TUE','WED','THU','FRI','SAT'][dt.getUTCDay()];
  const month = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][dt.getUTCMonth()];
  return { dow, day: dt.getUTCDate(), month, isToday: iso === getServerTodayIso() };
}

// Inspect a service's published availability for a given local date.
// Returns 'unavailable' (red) | 'available' (green) | 'none' (no shifts).
export function getDayAvailabilityKind(
  service: any,
  iso: string,
): 'unavailable' | 'available' | 'none' {
  if (!service) return 'none';
  if ((service.unavailable_dates || []).includes(iso)) return 'unavailable';
  const overrides = service.date_shift_overrides || {};
  const perDate = overrides[iso];
  if (Array.isArray(perDate) && perDate.length > 0) {
    if (perDate.some((s: any) => s && s.enabled)) return 'available';
    return 'none'; // override exists but everything disabled
  }
  // No per-date override — fall back to default shifts (rarely used now).
  const def = service.shifts || [];
  if (def.some((s: any) => s && s.enabled)) return 'available';
  return 'none';
}
