# Compliance register

What LegRoom (Ride Planner until 0.7.0) has to follow, and where it falls short. Reviewed against version 0.3.0 on 23 December 2026, with gaps 1, 2, 3, 5, 6 and 11 closed in 0.4.0 and gap 12 in 0.8.0. Gap 13, the website's "no cookies" words, closed the same day after a check of the live site. This is a careful reading of published rules, not legal advice.

Update this file when a gap closes, a service is added or terms change. `.claude/agents/compliance.md` checks changes against it.

## Open gaps

| # | Gap | Where | Fix before |
|---|---|---|---|
| 4 | The check-in (sleep, HRV, legs) and the times of calendar events and regular commitments always go with a chat message when a rider uses their own key, including to free services that may train on them. Event names stay out unless switched on, since 0.9.0. The included AI asks for agreement that names the health details first. A rider's own key doesn't | `server/coach.js` `slim`, `buildMessages` | Testers |
| 7 | "Delete everything" doesn't end the rider's registration with Polar. Disconnecting does | `server/app.js` `/api/wipe` | Polar users other than Johnny |
| 8 | Rides, charts and the plan's note on your longest recent ride, when built from Garmin data, don't always name Garmin, which its brand guidelines ask for beside the data and never only inside something that folds away. The Windows app now names it beside sleep, HRV, recovery, training load and the FTP estimate. Nor do the .fit, .zwo, .plan and calendar files, when the plan in them was shaped by Garmin data | `public/app.js`, iPhone charts in `RidesView.swift` | Garmin users other than Johnny |
| 9 | No privacy note. Both apps say it isn't medical advice, on the Science page and in Settings. On 23 December 2026 the owner chose that over a line telling riders to stop when unwell, so don't add one back. The AI is still told not to suggest training through illness | App and tester guide | Testers |
| 10 | No list of licences for the bundled packages. All 86 in 0.3.0 were permissive. 0.4.0 has 100, plus Electron and Chromium, and 0.9.0 adds `qrcode-generator` (MIT), and the new ones are unchecked, but most ask for their notice to travel with the app. The Newsreader and Figtree fonts (SIL Open Font License) ask for the same, and their licence files are inside both apps, but no screen lists them | Installer, iPhone app | Testers |
| 14 | An FTP estimate accepted, or a day fixed, in 0.3.0 from a service that was disconnected before updating to 0.4.0 left no trace of its source, so an AI can see it. Typing the FTP again and freeing the day clears it. The same goes for a 0.3.0 file with no service rides brought into the iPhone app or restored on Windows: its FTP and goals count as typed | `server/app.js`, first start of 0.4.0, `server/restore.js` | Nobody but Johnny used 0.3.0 |
| 15 | A chat answer that arrives after "Delete everything" is saved in the emptied database. The iPhone app stops the chat first, so this is the Windows app only | `server/app.js` `/api/chat`, `/api/wipe` | Testers |
| 16 | The iPhone app has no way to export its data, and calendar titles are on for every calendar by default | `ios/RidePlanner/Screens/SettingsView.swift`, `Core/PhoneCalendar.swift` | Testers |
| 17 | The iPhone privacy manifest says no data is collected. Whether an AI reached with the rider's own key counts isn't settled. The same goes for Open-Meteo, which gets the town search and rough position and may keep them in its logs for up to 90 days | `ios/RidePlanner/Resources/PrivacyInfo.xcprivacy` | App Store |
| 18 | `server/fit.js` writes .fit files from Garmin's public description of the format, without its software kit. Its [licence](https://developer.garmin.com/fit/download) was read only in part, and whether it covers our own writer isn't settled | `server/fit.js` | Public or paid release |
| 19 | WHOOP's terms limit passing on its data or anything made from it without the owner's say. They don't mention a rider exporting their own plan, which WHOOP may have shaped | Session downloads | WHOOP users other than Johnny |
| 21 | The name LegRoom has only had a first look: one UK trade mark, for footwear, whose classes weren't confirmed, and an unrelated "Leg Room" app under Health & Fitness in the App Store. EU and US registers, Google Play and the Microsoft Store are unchecked | App name | Public or paid release |
| 22 | The iPhone app says a chat message sends calendar titles. Since 0.9.0 it sends the times of events and of regular commitments and whether each is draining, but no names, and has no switch for them. It also doesn't mention travel to work or university, which goes once the AI has set it. The website's AI wording says which version it applies to, so it can go out before 0.9.1. The rest of its new wording goes out with 0.9.0 | iPhone `SettingsView.swift` and `CoachView.swift` | Testers |
| 23 | Sessions sent to intervals.icu don't carry the "Planned by LegRoom" note that keeps downloaded ones from being read back. If that calendar is linked here, they could count as commitments and reach an AI, even when shaped by data that isn't shared. Check that intervals.icu still reads the workout with the note in it | `server/intervals.js` `events` | intervals.icu users other than Johnny |
| 24 | The included AI went online on 24 December 2026 with Johnny's yes. The website, privacy page and agreement card were changed with it, use rules and an 18 or over line added, and the assessment written (`docs/ai-chat-assessment.md`). Cloudflare says its [data processing terms](https://www.cloudflare.com/trust-hub/gdpr/) are part of the self-serve agreement, with nothing to sign. Still open: Johnny reads and agrees the assessment, and does the ICO [fee self-assessment](https://ico.org.uk/for-organisations/data-protection-fee/self-assessment/), since Johnny now handles riders' health data | `ai-service/`, `site/` | Testers |
| 25 | The included AI asks riders to say they are 18 or over, as in the tester plan. A rider's own key doesn't ask. If under-18s may use the chat, the ICO's Children's code needs a look first | App | Public release |
| 26 | Older Wahoo sessions use a .plan format described only by riders, not by Wahoo. MyWhoosh rides are read from the app's own folder on the rider's computer, and Zwift sessions are written to its workout folder. Neither company's terms on this were found. Nothing goes to any of them from LegRoom, and no account or sign-in is used | `server/plan-file.js`, `server/outbox.js`, `server/folders.js` | Public or paid release |
| 27 | Sync carries check-ins, sleep, HRV and event names between the rider's own two devices. It is built from the platforms' standard encryption (AES-256-GCM), which an App Store or TestFlight upload has to declare for export rules. The app's `ITSAppUsesNonExemptEncryption` answer hasn't been checked against that | iPhone project settings | TestFlight |
| 28 | "Why is today planned like this?", answered without an AI, saves today's session, whether a ride was recorded and the names of today's calendar events in the chat. Disconnecting a service or removing a calendar doesn't clear those replies. No AI ever sees them, and the rider can clear the chat. Clearing them on disconnecting would close this | `server/quick.js`, `server/app.js` | Testers |

## What changes with the audience

| | Johnny only | Private testers, free | Public or paid |
|---|---|---|---|
| Garmin | Personal key allowed for own, non-commercial use | Keep hidden until Garmin answers | Needs Garmin's developer programme |
| intervals.icu | Personal key | Needs its sign-in (OAuth) | Same, and Garmin data may stop flowing through it |
| Strava | No | No | No |
| Open-Meteo | Free | Free while there are no ads or subscriptions | Paid plan |
| Included AI | Online for testers, Windows only | Free, with a daily limit. Riders agree first, and connected services' data stays out | Same. Charging for it makes the whole app commercial, which touches the Garmin and Open-Meteo rows |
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
| Workers AI: inputs and outputs aren't kept after the answer or used for training. Counts, times and status may be. It can keep content where the law requires. Read through a tool that paraphrased part of it | [Cloudflare](https://developers.cloudflare.com/workers-ai/platform/data-usage/) | 24 Dec 2026 |
| Health data needs explicit consent: a clear statement in words that says what kind of data, opt-in and easy to take back | [ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/lawful-basis/special-category-data/what-are-the-conditions-for-processing/) | 24 Dec 2026 |
| An app that sells a subscription on iPhone must offer it through Apple's in-app purchase, and may not unlock it with a licence key alone (3.1.1, 3.1.3(b)) | [Apple](https://developer.apple.com/app-store/review/guidelines/) | 24 Dec 2026 |
| Purely personal activity is outside UK GDPR. Anything linked to a professional or commercial activity isn't | [ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/exemptions/a-guide-to-the-data-protection-exemptions/) | 23 Dec 2026 |
| Who is exempt from the data protection fee | [ICO](https://ico.org.uk/for-organisations/data-protection-fee/data-protection-fee/exemptions/) | 23 Dec 2026 |
| General fitness isn't usually a medical purpose, but a disclaimer doesn't undo a medical claim made elsewhere | [MHRA](https://assets.publishing.service.gov.uk/media/6abf6c8c943e890cb55e5e52/Medical_device_stand-alone_software_including_apps__including_IVDMDs.pdf) | 23 Dec 2026 |
| Tester terms can't exclude liability for injury or death caused by negligence | [CMA, section 3.20](https://assets.publishing.service.gov.uk/media/6a609329b00f3323bf1a23f3/unfair_contract_terms_guidance.pdf) | 23 Dec 2026 |
| Get explicit permission before personal data goes to an outside AI, link a privacy policy in the app, and keep health data out of iCloud. TestFlight builds should follow these too | [Apple 2.2, 5.1.1 to 5.1.3](https://developer.apple.com/app-store/review/guidelines/) | 23 Dec 2026 |
| A privacy notice must give identity and contact, purposes, lawful basis, recipients, transfers, retention, rights (objecting shown separately) and the ICO | [ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/the-right-to-be-informed/what-privacy-information-should-we-provide) | 23 Dec 2026 |
| Acknowledge a data protection complaint within 30 days, then look into it and give the outcome without undue delay | [ICO](https://ico.org.uk/for-organisations/how-to-deal-with-data-protection-complaints) | 23 Dec 2026 |
| WHOOP: written approval before any public statement that names it (5.1, 5.2) | [WHOOP API terms](https://developer.whoop.com/api-terms-of-use/) | 24 Dec 2026 |
| Polar: its name may say what works together (7.3), but marketing with its name or logo needs written consent (7.4) | [Polar API agreement](https://www.polar.com/en/legal/polar-api-agreement) | 24 Dec 2026 |
| Microsoft: plain product names are fine, its logos and icons need a licence | [Microsoft](https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks) | 24 Dec 2026 |
| Hold evidence for factual advertising claims, don't exaggerate, and don't let the small print contradict the headline. Matters for "science backed" on the website. Read through a tool that paraphrased it | [CAP Code, section 3](https://www.asa.org.uk/type/non_broadcast/code_section/03.html) | 24 Dec 2026 |
| Cloudflare bot protection and challenges set cookies | [Cloudflare](https://developers.cloudflare.com/fundamentals/reference/policies-compliances/cloudflare-cookies/) | 23 Dec 2026 |

## Not settled

- Whether testers may each use their own Garmin key in this app. The question to Garmin is drafted and unsent.
- Whether Garmin accepts the AI chat for other users.
- Johnny is treated as the controller for website visits and emails to hello@legroom.me, and `site/privacy.html` covers those. It gives a first name only, and whether that is enough identity isn't confirmed. Tester feedback needs its own notice before testing starts (gap 9). The ICO fee self-assessment is still to do.
- Whether plain iPhone screens, without Apple's device frames, are fine on the website. Apple's [marketing rules](https://developer.apple.com/app-store/marketing/guidelines/) ask for its frames, but license its artwork only for apps on the App Store, so the site shows cropped screens and no frames. Look again before an App Store release.
