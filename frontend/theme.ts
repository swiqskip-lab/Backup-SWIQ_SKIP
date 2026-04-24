// Theme constants derived from /app/design_guidelines.json
export const COLORS = {
  background: '#FAF9F6',
  surface: '#FFFFFF',
  surfaceMuted: '#F3F2EE',
  primary: '#203A43',
  primaryHover: '#172A30',
  accent: '#4A6D8C',
  textMain: '#1A1D1C',
  textMuted: '#6F7572',
  border: '#E8E6E1',
  // Universal semantic status colors (Open=green, Paused=orange, Offline=red)
  statusRunning: '#1F9D55',      // Green · Open
  statusRunningBg: '#E8F7EE',
  statusPaused: '#E07A1A',       // Orange · Paused
  statusPausedBg: '#FFF2E3',
  statusDelayed: '#D0342C',      // Red · Offline/Closed/Danger
  statusDelayedBg: '#FDECEB',
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const RADIUS = {
  card: 24,
  pill: 999,
  input: 16,
};

// Universal service status mapping. Use EVERYWHERE a service status is rendered
// so Open → green, Paused → orange, Offline/Closed → red is consistent across the app.
export type ServiceStatus = 'running' | 'paused' | 'closed' | 'offline' | string;

export interface StatusInfo {
  label: string;
  fg: string;
  bg: string;
  dot: string;
}

export function getServiceStatusInfo(status?: ServiceStatus | null): StatusInfo {
  const s = (status || '').toLowerCase();
  if (s === 'paused') {
    return { label: 'Paused', fg: COLORS.statusPaused, bg: COLORS.statusPausedBg, dot: COLORS.statusPaused };
  }
  if (s === 'closed' || s === 'offline') {
    return { label: 'Offline', fg: COLORS.statusDelayed, bg: COLORS.statusDelayedBg, dot: COLORS.statusDelayed };
  }
  // Default = running = open
  return { label: 'Open', fg: COLORS.statusRunning, bg: COLORS.statusRunningBg, dot: COLORS.statusRunning };
}
