// What a Prisma unique-constraint error (P2002) names. With the PostgreSQL
// driver adapter the constraint arrives in meta.driverAdapterError, not in
// meta.target; both are read. Lower case, without "_" or "-", so
// `key_digest`, `keyDigest` and `..._key_digest_key` all contain "keydigest".
export function uniqueViolationTarget(error) {
  if (error?.code !== 'P2002') return null;
  const meta = error.meta ?? {};
  const cause = meta.driverAdapterError?.cause ?? {};
  const parts = [
    ...(Array.isArray(meta.target) ? meta.target : [meta.target]),
    cause.constraint?.index,
    ...(cause.constraint?.fields ?? []),
  ].filter(Boolean);
  return parts.join(',').replace(/[_-]/g, '').toLowerCase();
}

export function isUniqueViolationOn(error, column) {
  const target = uniqueViolationTarget(error);
  return target !== null && target.includes(column);
}

// A serializable transaction that PostgreSQL aborted (40001).
export function isSerializationFailure(error) {
  return (
    error?.code === 'P2034' ||
    error?.originalCode === '40001' ||
    error?.cause?.originalCode === '40001' ||
    error?.kind === 'TransactionWriteConflict' ||
    error?.cause?.kind === 'TransactionWriteConflict'
  );
}
