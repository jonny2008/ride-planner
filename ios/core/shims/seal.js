// Swift does the locking, with Apple's own CryptoKit. The result is laid out as server/seal.js lays it out.
import { randomBytes } from './node.js';
export const newKey = () => randomBytes(32).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const plain = k => k.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - k.length % 4) % 4);
export const seal = (key, text, about) => { const s = host.seal(plain(key), text, about); if (!s) throw new Error('The sync key can’t be used'); return s; };
export const open = (key, sealed, about) => host.unseal(plain(key), sealed, about) ?? null;
