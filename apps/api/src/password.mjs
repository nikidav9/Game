import { argon2, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(argon2);
const params = Object.freeze({ memory: 19456, passes: 2, parallelism: 1, tagLength: 32 });
const saltLength = 16;

export async function hashPassword(password) {
  const nonce = randomBytes(saltLength);
  const bytes = await derive('argon2id', { ...params, message: Buffer.from(password), nonce });
  return ['argon2id', 'v=19', 'm=19456,t=2,p=1', nonce.toString('base64url'), bytes.toString('base64url')].join('$');
}

export async function verifyPassword(password, hash) {
  const parts = typeof hash === 'string' ? hash.split('$') : [];
  const salt = Buffer.from(parts[3] ?? '', 'base64url');
  const stored = Buffer.from(parts[4] ?? '', 'base64url');
  const valid = parts.length === 5 && parts[0] === 'argon2id' && parts[1] === 'v=19'
    && parts[2] === 'm=19456,t=2,p=1' && salt.length === saltLength && stored.length === params.tagLength;
  const bytes = await derive('argon2id', { ...params, message: Buffer.from(password), nonce: valid ? salt : Buffer.alloc(saltLength) });
  return valid && timingSafeEqual(bytes, stored);
}

export const tokenHash = (token) => createHash('sha256').update(token).digest();
export const createToken = () => randomBytes(32).toString('base64url');
