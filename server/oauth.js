// Signing in to a service with the rider's own developer app. The service sends the browser back to this computer.
import { randomBytes } from 'node:crypto';
import { UserError } from './errors.js';
import { json } from './http.js';

const waiting = new Map(); // state -> { id, app, redirect, until }

export function begin(id, conf, app, redirect) {
  for (const [k, v] of waiting) if (v.until < Date.now()) waiting.delete(k);
  const state = randomBytes(6).toString('base64url'); // eight characters, which WHOOP insists on
  waiting.set(state, { id, app, redirect, until: Date.now() + 10 * 60e3 });
  return `${conf.authorize}?${new URLSearchParams({ response_type: 'code', client_id: app.client, redirect_uri: redirect, scope: conf.scope, state })}`;
}
export async function finish(id, name, conf, { state, code }) {
  const w = waiting.get(state);
  waiting.delete(state);
  if (!w || w.id !== id || w.until < Date.now()) throw new UserError('That sign-in has expired. Start it again from Settings.');
  if (!code) throw new UserError(`${name} didn’t give permission, so nothing was connected.`);
  return { ...w.app, ...await token(name, conf, w.app, { grant_type: 'authorization_code', code, redirect_uri: w.redirect }) };
}
export async function token(name, conf, app, fields) {
  const basic = conf.basic, body = new URLSearchParams(basic ? fields : { ...fields, client_id: app.client, client_secret: app.secret });
  const t = await json(name, conf.token, { method: 'POST', body, headers: { Accept: 'application/json', ...(basic ? { Authorization: 'Basic ' + Buffer.from(`${app.client}:${app.secret}`).toString('base64') } : {}) } });
  if (!t?.access_token) throw new UserError(`${name} sent an unexpected answer when signing in.`, 502);
  return { access: t.access_token, refresh: t.refresh_token ?? null, until: t.expires_in ? Date.now() + t.expires_in * 1000 : null, user: t.x_user_id ?? null };
}
