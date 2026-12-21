// Post dates are shown in Pacific time, where the author lives.
// A pubDate written as a plain date (2026-12-19) has no time: it is shown as a date only.
// A pubDate with a time and offset (2026-12-19T15:02:00-08:00) is shown with the time.
export const SITE_TZ = 'America/Los_Angeles';

// YAML turns a plain date into midnight UTC, so that is how a date without a time looks after parsing.
export const hasTime = (d: Date) =>
  d.getUTCHours() !== 0 || d.getUTCMinutes() !== 0 || d.getUTCSeconds() !== 0 || d.getUTCMilliseconds() !== 0;

export function formatDate(d: Date, month: 'short' | 'long' = 'short') {
  // Date-only values are calendar dates: format them in UTC so they don't slip to the day before.
  const tz = hasTime(d) ? SITE_TZ : 'UTC';
  return d.toLocaleDateString('en-US', { year: 'numeric', month, day: 'numeric', timeZone: tz });
}

export function formatTime(d: Date) {
  if (!hasTime(d)) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: SITE_TZ, timeZoneName: 'short' });
}
