import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';

// Shared by the local enrollment tool and the Worker's login handler.
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const derive = (password, salt) => scryptSync(password, salt, 32, params);

export function makeCredential(owner, password) {
  const salt = randomBytes(16).toString('hex');
  return { version: 1, owner: owner.trim().toLowerCase(), salt, hash: derive(password, salt).toString('hex') };
}

export function readCredential(raw) {
  try {
    const value = JSON.parse(raw);
    if (value?.version === 1 && typeof value.owner === 'string' && /^[^\s@]+@[^\s@]+$/.test(value.owner) &&
        typeof value.salt === 'string' && /^[a-f0-9]{32}$/.test(value.salt) &&
        typeof value.hash === 'string' && /^[a-f0-9]{64}$/.test(value.hash)) return value;
  } catch { /* Missing or invalid credentials keep the site locked. */ }
  return null;
}

export function matchesPassword(password, credential) {
  return timingSafeEqual(derive(password, credential.salt), Buffer.from(credential.hash, 'hex'));
}
