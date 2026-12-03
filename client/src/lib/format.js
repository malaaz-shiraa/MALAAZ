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

const egp = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });
// Egyptian pounds, e.g. "1,310 جنيه".
export const formatEgp = (value) => `${egp.format(value ?? 0)} جنيه`;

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

// Arabic number agreement via the CLDR plural categories: one, two,
// few (3–10), many (11–99) and other (0, 100, 101, …).
const arabicPlural = new Intl.PluralRules('ar');

export const nouns = {
  requests: {
    one: 'طلب واحد',
    two: 'طلبان',
    few: '{n} طلبات',
    many: '{n} طلبًا',
    other: '{n} طلب',
  },
  centers: {
    one: 'مركز واحد',
    two: 'مركزان',
    few: '{n} مراكز',
    many: '{n} مركزًا',
    other: '{n} مركز',
  },
  places: {
    one: 'مكان واحد',
    two: 'مكانان',
    few: '{n} أماكن',
    many: '{n} مكانًا',
    other: '{n} مكان',
  },
  people: {
    one: 'فرد واحد',
    two: 'فردان',
    few: '{n} أفراد',
    many: '{n} فردًا',
    other: '{n} فرد',
  },
  memberships: {
    zero: 'بلا عضويات',
    one: 'عضوية واحدة',
    two: 'عضويتان',
    few: '{n} عضويات',
    many: '{n} عضوية',
    other: '{n} عضوية',
  },
};

export function countLabel(count, forms) {
  const value = Number(count) || 0;
  const form = forms[arabicPlural.select(value)] ?? forms.other;
  return form.replace('{n}', formatNumber(value));
}

export function formatPeople(count) {
  const value = Number(count);
  if (!Number.isInteger(value) || value < 1) return '—';
  return countLabel(value, nouns.people);
}
