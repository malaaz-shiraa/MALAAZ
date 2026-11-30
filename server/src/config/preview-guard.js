// Fail-closed database guard for the team preview (MALAZ_PREVIEW_MODE=1).
// The preview is reachable by the team through a tunnel and must only ever
// write to an isolated QA database. Pure and side-effect free so the server's
// environment validation and the preview scripts share one rule.

// Names that must never back the preview, whatever else is configured.
export const PROTECTED_DATABASES = Object.freeze([
  'malaz_dev',
  'malaz',
  'malaz_prod',
  'malaz_production',
  'malaz_staging',
  'postgres',
  'template0',
  'template1',
]);

// The preview only runs against explicitly isolated databases.
export const PREVIEW_DATABASE_PATTERN = /^malaz_(qa|preview)(_[a-z0-9]+)*$/;

export function databaseNameOf(databaseUrl) {
  try {
    const url = new URL(databaseUrl);
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    return null;
  }
}

// Returns a reason the preview must refuse this database, or null.
export function previewDatabaseIssue(databaseUrl, extraProtected = []) {
  const name = databaseNameOf(databaseUrl ?? '');
  if (!name) return 'preview DATABASE_URL is missing or invalid';
  const protectedNames = new Set([
    ...PROTECTED_DATABASES,
    ...extraProtected.map((value) => value.trim()).filter(Boolean),
  ]);
  if (protectedNames.has(name))
    return `database "${name}" is protected and can never back the preview`;
  if (!PREVIEW_DATABASE_PATTERN.test(name))
    return `database "${name}" is not an isolated preview database (expected malaz_qa or malaz_preview…)`;
  return null;
}

export function protectedDatabasesFrom(value) {
  return (value ?? '').split(',').filter((item) => item.trim());
}
