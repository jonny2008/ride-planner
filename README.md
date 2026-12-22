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

- **Outlook:** publish your calendar and paste its ICS link. Some universities turn this off, so you can also import an .ics file.
- **Garmin:** make a personal key at https://connect.garmin.com/app/settings/personalApiToken. It reads sleep, HRV and rides. It is for your own, non-commercial use and must not be shared. You can also import .fit files without a key.
- **AI:** needed only for the chat. Pick one of these and paste its key.

| Option | Cost | Can it use your Garmin data? | Get a key |
|---|---|---|---|
| Groq (GPT-OSS 120B) | Free, limited messages | Yes, if you switch it on | https://console.groq.com/keys |
| Google Gemini 3.5 Flash-Lite | Free, limited messages | No | https://aistudio.google.com/apikey |
| OpenRouter free models | Free, 50 messages a day | No | https://openrouter.ai/settings/keys |
| Mistral Small | Free trial plan | No | https://console.mistral.ai/api-keys |
| Claude Haiku 5.5 | Under 1 US cent a message | Yes, if you switch it on | https://platform.claude.com/settings/keys |
| OpenAI GPT-6 Luna | Under 1 US cent a message | Yes, if you switch it on | https://platform.openai.com/api-keys |
| Claude Opus 5.6 | Roughly 3 US cents a message | Yes, if you switch it on | https://platform.claude.com/settings/keys |

Costs per message are estimates. Prices, limits and data terms were checked on 22 December 2026. The "No" rows are services that may train on what they are sent, at least on some plans, which Garmin's terms don't allow.

For Claude you can also sign in from a terminal instead of pasting a key:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## What goes where

- The week is built on your computer by fixed rules in `shared/engine.js`. The AI only suggests changes, and nothing changes until you press Apply.
- A chat message sends the AI you picked your plan, goals, calendar titles, check-in, rides and recent chat. Garmin data is left out unless you switch it on in Settings. The server enforces that before each request, and switches it off when you change to another AI company.
- Claude Opus 5.6 needs 30-day data retention. If it declines a message, another Claude model answers.
- If you set a town, its coordinates go to Open-Meteo for the forecast. That service is free for non-commercial use.
- **Do not host this for other people as it is.** It has no accounts, and Garmin personal keys are for their owner only. Other riders need Garmin's official developer access. Google also says its free Gemini plan can't be used in an app offered to people in the UK, EEA or Switzerland.
- The recovery score, training load, season plan and FTP estimate are simple rules, not medical advice.

## For developers

| Folder | What is in it |
|---|---|
| `shared/engine.js` | Planning rules, with no page or network code |
| `server/` | Local server and storage. `garmin.js`, `calendar.js` and `weather.js` are the data sources, `providers.js` lists the AI services, `chat-api.js` and `coach.js` talk to them |
| `public/` | The page |
| `test/` | `npm test` |

To make the Windows zip: copy everything except `test/` to a new folder called `ride-planner`, run `npm ci --omit=dev` in it, put `node.exe` and `LICENSE` from the Windows x64 zip at https://nodejs.org/en/download in a `node/` folder inside it, then zip the folder.

Your plan, rides and keys live outside this folder, so they never end up in Git.
