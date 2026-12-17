import { randomBytes } from 'node:crypto';

// Crockford base32, the ULID alphabet.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * A ULID: 26 characters, 48 bits of millisecond timestamp then 80 random bits.
 * Because the time comes first, ULIDs sort in creation order as plain strings,
 * which is what lets `SK = ENTRY#<ulid>` list entries newest first.
 */
export const ulid = (now: number = Date.now()): string => {
  let time = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = randomBytes(16);
  let rand = '';
  for (let i = 0; i < 16; i++) rand += ALPHABET[bytes[i] % 32];
  return time + rand;
};

export const isUlid = (value: string): boolean => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(value);
