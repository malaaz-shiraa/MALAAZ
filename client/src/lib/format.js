// Arabic month/day names with Latin digits, so dates read consistently next to
// tracking codes, phone numbers and identifiers (which are always Latin).
const LOCALE = 'ar-EG-u-nu-latn';

const dateTime = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const date = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const longDay = new Intl.DateTimeFormat(LOCALE, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const number = new Intl.NumberFormat(LOCALE);
const relative = new Intl.RelativeTimeFormat('ar', {
  numeric: 'auto',
  style: 'long',
});

const valid = (value) => {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const formatDateTime = (value) => {
  const parsed = valid(value);
  return parsed ? dateTime.format(parsed) : '—';
};

export const formatDate = (value) => {
  const parsed = valid(value);
  return parsed ? date.format(parsed) : '—';
};

export const formatLongDay = (value = new Date()) => longDay.format(value);

export const formatNumber = (value) => number.format(value ?? 0);

export function formatRelative(value, now = Date.now()) {
  const parsed = valid(value);
  if (!parsed) return '—';
  const seconds = Math.round((parsed.getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'الآن';
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), 'hour');
  if (abs < 604_800)
    return relative.format(Math.round(seconds / 86_400), 'day');
  return formatDate(parsed);
}

export const shortId = (id) => (id ? String(id).slice(0, 8) : '—');

export const percent = (part, total) =>
  total ? Math.round(((part ?? 0) / total) * 100) : 0;
