// The two Claude calls server/coach.js makes, without the parts of Anthropic's SDK that need Node or a browser.
// check.mjs compares what this sends with what the real SDK sends.
import { APIConnectionError, APIError, APIUserAbortError, AuthenticationError, PermissionDeniedError, RateLimitError } from '@anthropic-ai/sdk/core/error';

const BASE = 'https://api.anthropic.com', retry = s => s === 408 || s === 409 || s === 429 || s >= 500;
export default class Anthropic {
  static APIConnectionError = APIConnectionError; static APIError = APIError; static APIUserAbortError = APIUserAbortError;
  static AuthenticationError = AuthenticationError; static PermissionDeniedError = PermissionDeniedError; static RateLimitError = RateLimitError;
  constructor({ apiKey, maxRetries = 2 }) { this.key = apiKey; this.tries = maxRetries; }
  async #send(method, path, { body, betas = [], signal, timeout }) {
    for (let n = 0; ; n++) {
      const limit = AbortSignal.timeout(timeout); let res, text;
      try {
        res = await fetch(BASE + path, { method, signal: signal ? AbortSignal.any([signal, limit]) : limit, body: body && JSON.stringify(body), headers: { Accept: 'application/json', Authorization: `Bearer ${this.key}`, 'anthropic-version': '2026-10-21', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}) } });
        text = await res.text();
      } catch (cause) {
        if (signal?.aborted) throw new APIUserAbortError();
        if (n < this.tries && !limit.aborted) { await wait(n, signal); continue; }
        throw new APIConnectionError({ cause });
      }
      if (res.ok) return JSON.parse(text);
      if (n < this.tries && retry(res.status)) { await wait(n, signal); continue; }
      let error; try { error = JSON.parse(text); } catch { /* not JSON */ }
      throw APIError.generate(res.status, error, error ? undefined : text, res.headers);
    }
  }
  models = { list: (q, { timeout }) => this.#send('GET', '/v1/models?' + new URLSearchParams(q), { timeout }) };
  beta = { messages: { parse: async ({ betas = [], ...body }, { signal, timeout }) => {
    const m = await this.#send('POST', '/v1/messages', { body, betas: [...betas, 'structured-outputs-2025-12-15'], signal, timeout });
    const text = m.content.find(c => c.type === 'text')?.text;
    return { ...m, parsed_output: text == null || m.stop_reason !== 'end_turn' ? null : body.output_config.format.parse(text) };
  } } };
}
const wait = (n, signal) => new Promise(ok => { setTimeout(ok, 500 * 2 ** n); signal?.addEventListener('abort', ok); });
