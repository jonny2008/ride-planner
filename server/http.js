// One way to call the outside services, with errors written for the rider.
import { UserError } from './errors.js';

export async function request(name, url, { okay = [], ...init } = {}) {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(30e3), ...init }); } catch { throw new UserError(`${name} didn’t answer. Try again in a few minutes.`, 502); }
  if (res.ok || okay.includes(res.status)) return res;
  if (res.status === 401 || res.status === 403) throw new UserError(`${name} didn’t accept the sign-in. Connect it again.`, 401, 'source_auth');
  if (res.status === 429) throw new UserError(`${name} asked for a pause. Try again later.`, 429);
  throw new UserError(`${name} returned an error (${res.status}).`, 502);
}
export async function json(name, url, init) {
  const res = await request(name, url, init), text = await res.text();
  if (!res.ok) return null;
  try { return text ? JSON.parse(text) : null; } catch { throw new UserError(`${name} sent an answer that couldn’t be read.`, 502); }
}
export const num = v => v != null && v !== '' && Number.isFinite(+v) ? +v : null;
