import { createHmac } from 'node:crypto';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function deriveTrackingCode({ idempotencyKey, key, keyVersion }) {
  const digest = createHmac('sha256', key)
    .update(`MALAZ:tracking-code:v${keyVersion}\0`, 'utf8')
    .update(idempotencyKey, 'utf8')
    .digest();
  let value = digest.readBigUInt64BE(0) >> 4n;
  const characters = Array(12);
  for (let index = 11; index >= 0; index -= 1) {
    characters[index] = alphabet[Number(value & 31n)];
    value >>= 5n;
  }
  return `MZ-${characters.slice(0, 4).join('')}-${characters.slice(4, 8).join('')}-${characters.slice(8).join('')}`;
}
