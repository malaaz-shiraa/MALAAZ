import { createHmac } from 'node:crypto';

// Short tracking codes "MZ-XXXX" (format version 3), enabled only with
// MALAZ_TRACKING_CODE_FORMAT=short (the default stays the 12-character
// version 2 code). Same Crockford base-32 alphabet: no O, I, L or U.
//
// Space: 32^4 = 1,048,576 codes; codes made only of digits are reserved
// for imported legacy codes ("MZ-1234", version 1), leaving 1,038,576.
// That is ~20 bits: collisions become likely after ~1,200 requests
// (birthday bound) and a guessed code hits an active request with
// probability active/1,038,576. Not suitable as an unrestricted public
// credential: see docs/api/README.md (tracking) for the guard and the
// production recommendation.
//
// Like version 2, the code is derived (HMAC-SHA256 with the server's
// tracking-derivation secret) from the citizen's random idempotency key,
// so a retried submission gets the same code and nothing is stored in
// plaintext. Each attempt index gives an independent candidate; the first
// one not already in use is taken (bounded).

export const TRACKING_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const SHORT_CODE_ATTEMPTS = 8;
export const SHORT_CODE_SPACE = 32 ** 4 - 10 ** 4;

export function deriveShortTrackingCode({
  idempotencyKey,
  key,
  keyVersion,
  attempt,
}) {
  const digest = createHmac('sha256', key)
    .update(`MALAZ:tracking-code-short:v${keyVersion}:${attempt}\0`, 'utf8')
    .update(idempotencyKey, 'utf8')
    .digest();
  let value = digest.readUInt32BE(0) >>> 12; // 20 uniform bits
  const characters = [];
  for (let index = 0; index < 4; index += 1) {
    characters.unshift(TRACKING_ALPHABET[value & 31]);
    value >>>= 5;
  }
  const body = characters.join('');
  // All-digit codes belong to the legacy format: never issue them.
  return /^\d{4}$/.test(body) ? null : `MZ-${body}`;
}

export function shortTrackingCandidates({ idempotencyKey, key, keyVersion }) {
  const codes = [];
  for (let attempt = 0; attempt < SHORT_CODE_ATTEMPTS; attempt += 1) {
    const code = deriveShortTrackingCode({
      idempotencyKey,
      key,
      keyVersion,
      attempt,
    });
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes;
}
