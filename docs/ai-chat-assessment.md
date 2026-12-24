# The included AI chat: risks and how they are handled

A short data protection impact assessment, drafted on 24 December 2026 for Johnny to read and agree. It isn't legal advice.

## What happens

A rider aged 18 or over opens the chat in the Windows app and agrees on a card that names what is sent. Each message then sends the message, recent chat, plan, goals, riding details, event times, and health details (sleep, HRV, legs, recovery, training load, rides with heart rate) to `ai.legroom.me`. That passes it to a model run by Cloudflare and returns the answer. Johnny is the controller and Cloudflare the processor.

- **Why:** to answer the rider. The app's other parts work without it, and common requests can be handled on the computer.
- **Lawful basis:** consent, and explicit consent for health details. Stopping is one button in Settings.
- **Who:** a few testers. At most 50 messages a day in all.
- **Kept:** a daily count for each copy of the app under a hashed random number. Cloudflare's backups of it can go back 30 days. No messages, answers or logs.

## Risks

| Risk | What is done | What is left |
|---|---|---|
| Health data is seen by someone else | Encrypted on the way, not stored, logs off. Cloudflare says it keeps nothing afterwards except where the law requires | Trust in Cloudflare, and in the settings staying as they are |
| Names of events give away private matters | Left out unless the rider switches them on | What riders type themselves |
| Data from Garmin or another service reaches it against its terms | The app's server leaves it out before every request, with tests | A mistake in later changes: tests and the compliance check cover it |
| Bad training advice | The rules build the week, nothing changes until Apply, illness gets rest and a pointer to a health professional, and the app says it isn't medical advice | The AI can still be wrong or word things badly |
| Handled outside the UK | Cloudflare's terms include UK transfer clauses. The card says it may be outside the UK, and the privacy page names the framework Cloudflare uses | - |
| Under-18s use it | The card asks for 18 or over | It isn't checked |
| Someone floods or misuses it | Limits by minute, rider and day. Use rules on the card | The day's allowance can be used up |

## Outcome

The remaining risk looks low for a small test with people Johnny knows. Look at this again before a public launch, a paid tier, another AI, the iPhone app, or a higher limit.

Agreed by Johnny: not yet.
