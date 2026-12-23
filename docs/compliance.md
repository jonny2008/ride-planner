# Compliance register

What Ride Planner has to follow, and where it falls short. Reviewed against version 0.3.0 on 23 December 2026. This is a careful reading of published rules, not legal advice.

Update this file when a gap closes, a service is added or terms change. `.claude/agents/compliance.md` checks changes against it.

## Open gaps

| # | Gap | Where | Fix before |
|---|---|---|---|
| 1 | Pressing "Use … W" on the FTP estimate saves a number worked out from Garmin rides as the rider's own. It then goes to any AI, even with Garmin sharing off or a provider that may never get Garmin data. Confirmed with made-up data | `server/rides.js` `estimateFtp`, `server/coach.js` `buildMessages` | Next version |
| 2 | Swapping two days fixes sessions chosen using Garmin or WHOOP data, and the AI then sees them as the rider's choice. Confirmed with made-up data | `server/app.js` `/api/swap` | Next version |
| 3 | Settings says nothing under "Rides and recovery" goes to an AI unless switched on. Rides from ride folders, in that same section, go with no switch | `public/index.html` | Next version |
| 4 | Calendar titles and the check-in (sleep, HRV, legs) always go with a chat message, including to free services that may train on them. Titles can hold health details and other people's names. There is no switch | `server/coach.js` `slim`, `buildMessages` | Testers |
| 5 | "Delete everything" leaves deleted text readable in the database file. Confirmed: a ride name was still there | `server/store.js` `wipe` | Testers |
| 6 | "Download my data" leaves out sleep and HRV nights and linked calendars, and doesn't say so | `server/app.js` `/api/export` | Testers |
| 7 | "Delete everything" doesn't end the rider's registration with Polar. Disconnecting does | `server/app.js` `/api/wipe` | Polar users other than Johnny |
| 8 | Rides and charts built from Garmin data don't always name Garmin, which its brand guidelines ask for beside the data | `public/app.js` | Garmin users other than Johnny |
| 9 | No privacy note, and no warning to stop when unwell outside the AI's own instructions | App and tester guide | Testers |
| 10 | No list of licences for the bundled packages. All 86 are permissive, but most ask for their notice to travel with the app | Installer | Testers |
| 11 | "Delete everything" on Windows leaves the saved GitHub update key, which is in its own file. Read in 0.4.0's code, not tested | `electron/updates.js` | Testers |
| 12 | The apps' own list of what a chat message sends leaves out riding details, recovery and training load. The website lists them | Settings, README, iPhone `CoachView.swift` | Testers |
| 13 | The website says it has no cookies or tracking. That is true of its own files, but a host can add cookies or visitor logs | `site/index.html` | Website going online |

## What changes with the audience

| | Johnny only | Private testers, free | Public or paid |
|---|---|---|---|
| Garmin | Personal key allowed for own, non-commercial use | Keep hidden until Garmin answers | Needs Garmin's developer programme |
| intervals.icu | Personal key | Needs its sign-in (OAuth) | Same, and Garmin data may stop flowing through it |
| Strava | No | No | No |
| Open-Meteo | Free | Free while there are no ads or subscriptions | Paid plan |
| Gemini free plan | Allowed | Not in an app offered to people in the UK, EEA or Switzerland, so hide it | Paid Gemini only |
| UK GDPR | Personal use is outside it | Likely applies to whatever Johnny receives: names, feedback, screenshots, reports | Applies |
| ICO fee | None | Use the self-assessment if tester data is kept on a computer | Use the self-assessment |
| iPhone | Own device | TestFlight, with Apple's rules on AI permission and a privacy policy | App Store review |

## Rules behind the table

Where a row has no link, the detail was read on 22 December 2026 and is in the README, `server/sources.js` or `server/providers.js`.

| Rule | Source | Last read |
|---|---|---|
| Garmin personal keys are for the owner's data and not for commercial apps serving several users. Selected data may go to an outside AI, and the user must check whether it trains on it | [Garmin FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) | 23 Dec 2026 |
| Name Garmin beside its data, in derived data and in exports | [Garmin brand guidelines](https://developer.garmin.com/downloads/brand/Garmin-Developer-API-Brand-Guidelines.pdf) | 23 Dec 2026 |
| Garmin's new terms reportedly stop other services passing its data on. No date given | [the5krunner](https://the5krunner.com/2026/10/14/garmin-api-intervals-third-party-apps/), not Garmin itself | 23 Dec 2026 |
| Strava data can't be used to run an AI app or be given to an AI company (sections 5.3 and 5.10). Read as extracts, not in full | [Strava API policy](https://www.strava.com/legal/api_policy) | 23 Dec 2026 |
| Free weather use excludes ads and subscriptions. Logs can hold the IP address and coordinates for 90 days. Credit needed | [Open-Meteo terms](https://open-meteo.com/en/terms) | 23 Dec 2026 |
| Groq doesn't keep messages by default, but may for up to 30 days to fix faults or look into abuse | [Groq: your data](https://console.groq.com/docs/your-data.md) | 23 Dec 2026 |
| Purely personal activity is outside UK GDPR. Anything linked to a professional or commercial activity isn't | [ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/exemptions/a-guide-to-the-data-protection-exemptions/) | 23 Dec 2026 |
| Who is exempt from the data protection fee | [ICO](https://ico.org.uk/for-organisations/data-protection-fee/data-protection-fee/exemptions/) | 23 Dec 2026 |
| General fitness isn't usually a medical purpose, but a disclaimer doesn't undo a medical claim made elsewhere | [MHRA](https://assets.publishing.service.gov.uk/media/6abf6c8c943e890cb55e5e52/Medical_device_stand-alone_software_including_apps__including_IVDMDs.pdf) | 23 Dec 2026 |
| Tester terms can't exclude liability for injury or death caused by negligence | [CMA, section 3.20](https://assets.publishing.service.gov.uk/media/6a609329b00f3323bf1a23f3/unfair_contract_terms_guidance.pdf) | 23 Dec 2026 |
| Get explicit permission before personal data goes to an outside AI, link a privacy policy in the app, and keep health data out of iCloud. TestFlight builds should follow these too | [Apple 2.2, 5.1.1 to 5.1.3](https://developer.apple.com/app-store/review/guidelines/) | 23 Dec 2026 |

## Not settled

- Whether testers may each use their own Garmin key in this app. The question to Garmin is drafted and unsent.
- Whether Garmin accepts the AI chat for other users.
- Whether keeping tester feedback makes Johnny a "controller" under UK GDPR. It probably does, so treat it that way: collect little, say why, and delete it after the alpha.
