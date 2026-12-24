// The Cloudflare side of the included AI: connects chat.js to Cloudflare's models, limiter and storage.
import { DurableObject } from 'cloudflare:workers';
import { allowance } from './allowance.js';
import { chat } from './chat.js';

export class Allowance extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.counts = allowance((text, ...values) => ctx.storage.sql.exec(text, ...values).toArray()); }
  async take(...a) {
    await this.ctx.storage.setAlarm(Date.now() + 864e5); // so the last day's counts go even if nobody writes again
    return this.counts.take(...a);
  }
  giveBack(...a) { this.counts.giveBack(...a); }
  alarm() { this.counts.clear(); }
}

export default {
  fetch: (request, env) => chat(request, { AI: env.AI, BURST: env.BURST, PER_RIDER: env.PER_RIDER, EVERYONE: env.EVERYONE, counter: () => env.ALLOWANCE.get(env.ALLOWANCE.idFromName('today')) }),
};
