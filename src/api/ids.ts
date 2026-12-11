import { randomBytes } from 'node:crypto';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const encodeTime = (time: number, length: number): string => {
  let value = time;
  let out = '';
  for (let i = length - 1; i >= 0; i -= 1) {
    out = CROCKFORD.charAt(value % 32) + out;
    value = Math.floor(value / 32);
  }
  return out;
};

/** Prefixed ULID: 10 time characters + 16 random characters (Crockford base32). */
export function newId(prefix: string): string {
  const time = encodeTime(Date.now(), 10);
  const random = Array.from(randomBytes(16), (byte) =>
    CROCKFORD.charAt(byte % 32),
  ).join('');
  return `${prefix}_${time}${random.slice(0, 16)}`;
}
