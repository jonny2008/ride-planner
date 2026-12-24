# The included AI

The chat that works without a key. The app sends a message here, this service adds the instructions, asks an AI that Cloudflare runs (OpenAI's open GPT-OSS 120B), and passes the answer back. A key can't be put inside the app, because anyone could take it out, so the app needs a service like this one.

**It is off.** Nothing deploys it, and the app doesn't offer it while `INCLUDED_URL` in `server/providers.js` is empty.

## What it keeps

- Messages, answers and addresses: nothing. Logs are off in `wrangler.jsonc`. Keep them off, and never log a message.
- How many messages each copy of the app sent today. The app sends a random number, which is hashed with the date, so one day's count can't be linked to the next. Counts are deleted by the first message of a new day, or a day after the last one. Cloudflare's own backups of that storage can go back [30 days](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

Cloudflare says it [doesn't keep what is sent to its AI or train on it](https://developers.cloudflare.com/workers-ai/platform/data-usage/), except where the law requires it to keep something.

## Limits and cost

Each rider gets 15 messages a day, and everyone together 50 (`vars` in `wrangler.jsonc`). Cloudflare gives 10,000 "neurons" a day [free](https://developers.cloudflare.com/workers-ai/platform/pricing/). On its free plan it refuses anything beyond that, so it can't produce a bill. On the 5 dollar a month Workers plan, extra use costs 0.011 US dollars per 1,000 neurons, so raise `EVERYONE` with that in mind.

There are no accounts, so someone determined could reinstall to get more messages. The limit for everyone is what protects the allowance.

## How good it is

Tried on 24 December 2026 with made-up weeks. Thinking at "low", it put an event on the wrong date in 4 of 11 messages. At "medium", the day and date agreed in all 10. The service checks that they agree and asks again once if they don't. "Next Thursday" was still read either way. The rider sees every change before applying it.

## Switching it on

Needs the owner's yes, because it puts a service online and changes what the website promises.

1. Change the website: the chat no longer goes "straight from your device to the company you picked, never through us", "We never see your training" needs to say that chat messages pass through and aren't kept, and the AI no longer needs a key. Add the chat to the privacy page, with who is responsible, the reason in law, Cloudflare and the counts. Name who is responsible on the agreement card too.
2. Finish the checks in gap 24 of `docs/compliance.md`.
3. `npx wrangler deploy -c ai-service/wrangler.jsonc`, signed in to the Cloudflare account that holds legroom.me. It creates `ai.legroom.me`.
4. Send a made-up message and check that nothing shows up in the logs.
5. Set `INCLUDED_URL` to `https://ai.legroom.me`, raise the version and release.

The iPhone app stays without it until it has a screen for agreeing (`included: false` in `ios/core/entry.js`).
