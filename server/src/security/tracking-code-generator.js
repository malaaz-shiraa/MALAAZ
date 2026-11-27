import { randomBytes } from 'node:crypto';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function generateTrackingCode() {
  const bytes = randomBytes(12);
  const characters = Array.from(bytes, (byte) => alphabet[byte & 31]);
  return `MZ-${characters.slice(0, 4).join('')}-${characters.slice(4, 8).join('')}-${characters.slice(8).join('')}`;
}
