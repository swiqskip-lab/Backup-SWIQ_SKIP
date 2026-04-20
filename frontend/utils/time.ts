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
