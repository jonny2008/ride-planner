# Ride Planner

Plans your cycling week around your calendar, recovery, weather and goals. It runs on your own computer and opens in your browser.

## Start it on Windows

1. Right-click the zip and choose **Extract All**.
2. Open the new folder and double-click **start.bat**. Windows may show a "protected your PC" notice because the app is unsigned. Choose **More info**, then **Run anyway** if you are happy to.
3. The app opens at http://127.0.0.1:4780. Keep the black window open while you use it, and close it to stop.

With Node 22.13 or newer on any computer: `npm install`, then `npm start`.

To update, replace the folder. Your data is kept separately in `%APPDATA%\ride-planner` (`~/.ride-planner` on Mac and Linux). Your keys are stored there unencrypted.

## Connect your accounts

All of these are in **Settings**, and all are optional.

- **Calendars:** Outlook, Google, Apple and anything else with an ICS or webcal link. Settings shows where each one keeps its link. Some universities turn links off, so you can also import an .ics file.
- **Garmin:** make a personal key at https://connect.garmin.com/app/settings/personalApiToken. It reads sleep, HRV and rides. It is for your own, non-commercial use and must not be shared.
- **Other services:** see the table below.

| Service | Reads | Sends | Can an AI use it? | How to connect |
|---|---|---|---|---|
| Garmin | Sleep, HRV, rides | | If you switch it on | Personal key |
| intervals.icu | Rides, except those from Strava or Garmin | Planned sessions, which it can pass to Garmin or Wahoo | If you switch it on, except rides from Wahoo | API key |
| Polar | Sleep, HRV, rides uploaded after connecting | | If you switch it on | Your own client at https://admin.polaraccesslink.com |
| WHOOP | Sleep, HRV | | Never | Your own app at https://developer.whoop.com |
| Ride folders | .fit, .tcx and .gpx files from Zwift, Dropbox and so on | | Yes, they are your files | Pick a folder |

Terms were checked on 22 December 2026. Left out: **Strava** bans its data in AI apps, **Oura** only allows AI through its own connector, **Wahoo** doesn't let apps pass its data on, and **Withings** can't sign in to an app that runs only on your computer.

To get planned sessions on a Garmin: connect intervals.icu here, connect Garmin in intervals.icu's settings and tick "Upload planned workouts" there, then press **Send my sessions to intervals.icu**. intervals.icu passes on about a week at a time.

- **AI:** needed only for the chat. Pick one of these and paste its key.

| Option | Cost | Can it use data from connected services? | Get a key |
|---|---|---|---|
| Groq (GPT-OSS 120B) | Free, limited messages | Yes, if you switch it on | https://console.groq.com/keys |
| Google Gemini 3.5 Flash-Lite | Free, limited messages | No | https://aistudio.google.com/apikey |
| OpenRouter free models | Free, 50 messages a day | No | https://openrouter.ai/settings/keys |
| Mistral Small | Free trial plan | No | https://console.mistral.ai/api-keys |
| Claude Haiku 5.5 | Under 1 US cent a message | Yes, if you switch it on | https://platform.claude.com/settings/keys |
| OpenAI GPT-6 Luna | Under 1 US cent a message | Yes, if you switch it on | https://platform.openai.com/api-keys |
| Claude Opus 5.6 | Roughly 3 US cents a message | Yes, if you switch it on | https://platform.claude.com/settings/keys |

Costs per message are estimates. Prices, limits and data terms were checked on 22 December 2026. The "No" rows are services that may train on what they are sent, at least on some plans, which these services' terms don't allow.

For Claude you can also sign in from a terminal instead of pasting a key:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## What goes where

- The week is built on your computer by fixed rules in `shared/engine.js`. The AI only suggests changes, and nothing changes until you press Apply.
- A chat message sends the AI you picked your plan, goals, calendar titles, check-in, rides and recent chat. Data from each connected service is left out unless you switch it on in Settings. The server enforces that before each request, and switches it off when you change to another AI company.
- Claude Opus 5.6 needs 30-day data retention. If it declines a message, another Claude model answers.
- If you set a town, its coordinates go to Open-Meteo for the forecast. That service is free for non-commercial use.
- **Do not host this for other people as it is.** It has no accounts, and Garmin personal keys are for their owner only. Other riders need Garmin's official developer access. Google also says its free Gemini plan can't be used in an app offered to people in the UK, EEA or Switzerland.
- When Garmin and another service have the same night or ride, Garmin's is used. For Polar and WHOOP, HRV counts as unbalanced or low when last night is well below your own last two months, after 14 nights.
- The recovery score, training load, season plan and FTP estimate are simple rules, not medical advice.

## For developers

| Folder | What is in it |
|---|---|
| `shared/engine.js` | Planning rules, with no page or network code |
| `server/` | Local server and storage. `sources.js` lists the connected services and their AI rules, with one file for each. `folders.js` and `tracks.js` read ride files, `calendar.js` and `weather.js` read those two, `providers.js` lists the AI services, `chat-api.js` and `coach.js` talk to them |
| `public/` | The page |
| `test/` | `npm test` |

To make the Windows zip: copy everything except `test/` to a new folder called `ride-planner`, run `npm ci --omit=dev` in it, put `node.exe` and `LICENSE` from the Windows x64 zip at https://nodejs.org/en/download in a `node/` folder inside it, then zip the folder.

Your plan, rides and keys live outside this folder, so they never end up in Git.
