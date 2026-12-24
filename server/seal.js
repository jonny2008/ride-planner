// Locks what two linked devices say to each other, with AES-256-GCM. Only a device holding the key can read it or make another.
// `about` isn't secret, but the message can't be opened without the same one, so an old answer can't be passed off as a new one.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const newKey = () => randomBytes(32).toString('base64url');
export function seal(key, text, about) {
  const nonce = randomBytes(12), c = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), nonce).setAAD(Buffer.from(about));
  return Buffer.concat([nonce, c.update(text, 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
export function open(key, sealed, about) { // null when it wasn't locked with this key
  const b = Buffer.from(sealed, 'base64');
  if (b.length < 28) return null;
  try { const d = createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), b.subarray(0, 12)).setAAD(Buffer.from(about)); d.setAuthTag(b.subarray(-16)); return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8'); } catch { return null; }
}
