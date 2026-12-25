# LegRoom

Plans your cycling week around your calendar, recovery, weather and goals. It is a Windows app with a companion for iPhone, and what it knows is stored on your own devices. "What goes where" below lists what leaves them.

## Install it on Windows

1. Open **LegRoom-Setup** from the newest [release](https://github.com/jonny2008/ride-planner/releases/latest). It installs for you only, needs no administrator, and puts LegRoom on the desktop and in the Start menu.
2. Windows may say it "protected your PC", because the installer isn't signed. Choose **More info**, then **Run anyway** if you are happy to. If Smart App Control is on, Windows may block unsigned apps altogether.

The app was called Ride Planner up to version 0.7.0. Install LegRoom over it, or let it update: LegRoom takes its place, and your plan, settings and keys carry over. If Ride Planner was pinned to the taskbar, pin LegRoom again.

If you used the oldest version, with the black window, close that window first. You can then delete its folder.

## Updates

The app looks for a new version when it opens and every four hours, downloads it quietly and puts it in when you close the app. **Settings, Updates** shows where it is up to.

The releases are in this private repository, so the app needs a key that can read them. Settings links to the right GitHub page: choose **Only select repositories**, pick `ride-planner`, and leave **Contents** on read-only. The key is stored encrypted for your Windows account and is never part of the app. Without a key the app works as usual but doesn't update itself. It only looks for a public `ride-planner-downloads` repository, which doesn't exist unless the owner makes one.

## Your data

It is in `%APPDATA%\ride-planner` (`~/.ride-planner` on Mac and Linux), apart from the app and still under the old name, so updating or uninstalling leaves it alone. Keys for the connected services are stored there unencrypted.

**Settings, Download my data** saves your plan, rides, sleep, calendars and AI chat in one file. **Restore from a download** puts all but the chat back, on a new computer too. Keys and calendar links aren't in it, so add those again. The file is plain text, so keep it somewhere private.

## The same plan on your iPhone

Built, but not shown in Settings until there is an iPhone version that can use it. `SYNC` in `server/name.js` turns it on, and `RIDE_PLANNER_SYNC=1` shows it for a trial.

**Settings, Sync with your iPhone** is off until you turn it on, and needs no account. Press **Link my iPhone**, then scan the code with LegRoom on the phone, under Settings, Sync with your computer. You choose which of the two plans to keep, and from then on changes on either side reach the other.

- The phone talks straight to the computer over your own Wi-Fi. Everything is encrypted with a key only the two have, and nothing is kept online.
- Both need LegRoom open, on the same Wi-Fi. Changes made apart are joined the next time they meet. For each goal, day or setting, the later change wins.
- **What goes across:** the plan, goals, settings, check-ins, rides, sleep, HRV and calendar events for five weeks. Keys, the chat, what an AI may use and the places in your calendar don't.
- A service such as Garmin only needs connecting on one of them. Its data leaves the other the next time the two meet after you disconnect it or stop syncing, or after 60 days without a sync. After deleting everything on the computer, press Stop syncing on the phone as well.
- Windows may ask whether LegRoom may use your network. Allow it on private networks. That can need an administrator. Only devices with a home or office network address can connect, never the internet. Some university and guest Wi-Fi stops devices from reaching each other, and then sync can't work there.

## Connect your accounts

All of these are in **Settings**, and all are optional.

- **Calendars:** Outlook, Google, Apple and anything else with an ICS or webcal link. Settings shows where each one keeps its link. Some universities turn links off, so you can also import an .ics file.
- **Garmin:** make a personal key at https://connect.garmin.com/app/settings/personalApiToken. It reads sleep, HRV and rides. It is for your own, non-commercial use and must not be shared.
- **Other services:** see the table below.

| Service | Reads | Sends | Can an AI use it? | How to connect |
|---|---|---|---|---|
| Garmin | Sleep, HRV, rides | | If you switch it on | Personal key |
| intervals.icu, if you already use it | Rides, except those from Strava or Garmin | Planned sessions | If you switch it on, except rides from Wahoo | API key |
| Polar | Sleep, HRV, rides uploaded after connecting | | If you switch it on | Your own client at https://admin.polaraccesslink.com |
| WHOOP | Sleep, HRV | | Never | Your own app at https://developer.whoop.com |
| Ride folders | .fit, .tcx and .gpx files from Zwift, Dropbox and so on | | Always, they are your files | Pick a folder |

Terms were checked on 22 December 2026. Left out: **Strava** bans its data in AI apps, **Oura** only allows AI through its own connector, **Wahoo** doesn't let apps pass its data on, and **Withings** can't sign in to an app that runs only on your computer.

- **AI:** needed only for a real conversation in the chat. Without one, the chat still handles common requests, such as a bad night, an exam, an easy day or fewer hours (`server/quick.js`). That part runs on your computer and sends nothing. An AI is included on Windows, with no key or account and a daily limit ([ai-service/README.md](ai-service/README.md)). It asks you to agree before anything is sent, and data from connected services never goes to it. If you prefer your own, pick one of these and paste its key.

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

## Fit it around your days

Under your week is a short list of things the plan works around. Each is one box or menu, the plan updates as soon as you change it, and the text beside it says what it is doing this week.

- **Town:** brings in the forecast. It is read hour by hour for the next six days, so a ride can go in the dry part of a day, and by whole days after that.
- **Riding outside:** how much rain you ride in, and whether you ride in the dark.
- **Riding indoors:** sessions move inside when it is bad outside, up to the longest you want to ride there. You can also always ride indoors.
- **Work or university:** keeps travel time free around anything away from home. Calendar events with a place count by themselves, and you can tick others on the day. If you cycle there, those minutes count towards your weekly hours, except on days with bad weather.
- **Every week I'm busy:** work, lectures or anything else at a fixed time. Rides go around it, and on any day you can say "Not this week".
- **Hours you can ride**, and when you like to.
- **Weekday rides:** the longest one can be. Weekend rides aren't affected.

A hard session that is too long for the weekday limit or the free gap is cut to as little as 45 minutes, with the efforts as hard as before. "All the reasons" says so on that day.

Above your week, the page names the rides that matter most and the one to leave out first if you run out of time.

Setup also offers one or two gym sessions a week. You can add, change or remove them under your goals.

Setup asks how much you ride now. Below six hours a week, the plan starts near that and grows by half an hour, or a tenth, each week until it reaches the hours you asked for. You can change the answer in **Settings, About you**, and the Science page explains it.

The morning check-in only asks about HRV once you say your watch or app shows it, or a connected service sends it. Press an answer again to take it back.

Rides you put in your own calendar from here aren't read back as commitments. They are known by their event id, or by "Planned by LegRoom" in the note.

## Take a session with you

Pick a day and press **Send it to a device**. No other account is needed. Choose to follow the session by watts, heart rate or how hard it feels.

| What you have | How the session gets there |
|---|---|
| No bike computer, or a gym bike | **Start this session** counts down each part on the computer's screen, with beeps and a voice if you want them. Save the ride at the end |
| A phone | Copy the steps into a message or note, or download the week for your calendar. Each ride holds its steps |
| Garmin that shows up as a drive over USB | One press puts this week's and next week's sessions on it, and replaces the ones put there before. Another brings in the rides saved on it, which count as Garmin's, so an AI only sees them if you switch that on |
| Other Garmins, including newer watches | Download the .fit file and copy it into `GARMIN/NewFiles` on the device |
| Hammerhead Karoo | Upload the .fit file under Workouts at dashboard.hammerhead.io |
| Wahoo ACE, BOLT 3 or ROAM 3 | One press puts both weeks in a folder and opens it. Turn on USB access for the device in the Wahoo app, then copy the files into its `plans` folder. This is Wahoo's own route |
| Older Wahoo ELEMNT, BOLT or ROAM | The same, with .plan files, which only work with a power target. Wahoo doesn't support this route, and riders report mixed results |
| Zwift on the same computer | One press puts both weeks in Zwift's workout folder. Restart Zwift to see them |
| MyWhoosh | One press puts both weeks in a folder and opens it. Import each at workout.mywhoosh.com with your MyWhoosh account |
| ROUVY and other indoor apps | Download the .zwo file |
| COROS, Suunto, Polar | We found no dependable way to load a file from a computer. Use the screen or a phone for the steps |

If the plan changes after you have sent sessions somewhere, the page says so and offers to send them again.

These routes were checked in December 2026 from the makers' and other apps' help pages, not on the devices. The .fit files read correctly in Garmin's own software kit. Sending sessions straight to a Garmin account needs Garmin's approval as a business, because personal keys only read.

If you already use intervals.icu, connect it in Settings and it can take your sessions and pass them to a Garmin or Wahoo.

## Rides that come in by themselves

Under **Rides**, the app offers any ride folder it finds from Zwift, MyWhoosh or Dropbox on this computer. Choose it once, and new rides are added while the app is open, checked every five minutes. A Wahoo gets there through Dropbox: switch Dropbox on in the Wahoo app and install Dropbox on the computer. Files Strava made are left out.

## When your week changes

Linked calendars are read again while the app is open. If a new, moved or dropped commitment changes the plan, only the rides it touches move where that is possible, and the Plan page says what changed and why until you press **Got it**.

## What goes where

- The week is built on your computer by fixed rules in `shared/engine.js`. The AI only suggests changes, and nothing changes until you press Apply.
- With no AI in use, chat messages stay on your computer, and an AI you add later never sees that part of the chat. Otherwise, a chat message sends the AI you use (the included one through LegRoom’s own service on Cloudflare, after you agree) your plan, goals, when your calendar events and regular commitments are and whether they are draining, check-in, recovery score, training load, rides, riding details (FTP, power meter, trainer, the hours and weather you ride in, the longest you ride on a weekday and indoors, how many minutes away work or university is, and on which days you cycle there) and recent chat. The names of calendar events go only if you switch that on. Data from each connected service is left out unless you switch it on in Settings, and so is what the plan kept from it: an FTP estimate you accepted, planned sessions you fixed or swapped, and suggestions you applied from an AI that could see it. The server enforces that before each request, and switches it off when you change to another AI company.
- Claude Opus 5.6 needs 30-day data retention. If it declines a message, another Claude model answers.
- If you set a town, the name you type and its coordinates, rounded to about a kilometre, go to Open-Meteo for the forecast. That service is free for non-commercial use.
- The plan only uses whether an event is away from home. The place itself stays in the calendar copy on your computer and in your data download. Your town, event places and your away marks never go to the AI, but the minutes you cycle there and back on each day do.
- **Do not host this for other people as it is.** It has no accounts, and Garmin personal keys are for their owner only. Other riders need Garmin's official developer access. Google also says its free Gemini plan can't be used in an app offered to people in the UK, EEA or Switzerland.
- When Garmin and another service have the same night or ride, Garmin's is used. For Polar and WHOOP, HRV counts as unbalanced or low when last night is well below your own last two months, after 14 nights.
- The recovery score, training load, season plan and FTP estimate are simple rules, not medical advice. The **Science** page says what each rule rests on, how strong the evidence is and which parts are our own judgement.

## For developers

| Folder | What is in it |
|---|---|
| `shared/engine.js` | Planning rules, with no page or network code |
| `shared/science.js` | What the Science page says about each rule, with its sources. Change it together with the rule |
| `server/` | Local server and storage. `sources.js` lists the connected services and their AI rules, with one file for each. `folders.js` and `tracks.js` read ride files, `calendar.js` and `weather.js` read those two, `files.js` and `fit.js` make the downloads, `restore.js` puts back a data download, `device.js` works with a plugged-in Garmin, `outbox.js` and `plan-file.js` prepare sessions for Wahoo, MyWhoosh and Zwift, `shift.js` works out what a changed calendar did, `providers.js` lists the AI services, `chat-api.js` and `coach.js` talk to them |
| `server/link.js` | Sync with the iPhone: pairing, what goes across and what doesn't. `merge.js` joins two plans, `seal.js` encrypts, `door.js` listens on port 4781 (`RIDE_PLANNER_DOOR`), only while a phone is linked or being linked, and after stopping until the phone has heard of it, for 30 days at most |
| `ai-service/` | The small service behind the included AI. It is separate from the app and the website, and deployed by hand |
| `public/` | The page |
| `electron/` | The Windows app: its window, the process the server runs in, and updates |
| `scripts/windows-check.mjs` | Installs, opens, updates and removes the app on a GitHub Windows machine |
| `test/` | `npm test` |

With Node 22.13 or newer: `npm install`, then `npm start` to use it in a browser or `npm run app` for the window.

To release a version, raise `version` in `package.json`, push it to `main`, then start the **Windows app** workflow on `main` with "release" ticked. GitHub tests it, builds the installer, tries it on a Windows machine and publishes the release, and installed apps pick it up. Start it without "release", from any branch, for a trial: its screenshots go on a draft release.

Your plan, rides and keys live outside this folder, so they never end up in Git.

### A copy for testers

`npm run build:testers` makes `dist-testers/LegRoom-Testers-Setup-<version>.exe`. It is the same app without Garmin, intervals.icu, Polar and WHOOP, because those need each rider to make their own developer key, and without the update key. `TESTERS` in `server/name.js` switches it, and `RIDE_PLANNER_TESTERS=1 npm start` shows it without building. Windows sees it as the same app, so it would replace the owner's own copy.

### Builds and free minutes

Nothing builds on a push or a pull request. GitHub Free includes $12 of build time a month, which it shows as 2,000 minutes of its Linux machines. Each job is rounded up to a whole minute, and the [price depends on the machine](https://docs.github.com/en/billing/reference/actions-minute-multipliers): $0.006 a minute for Linux, $0.010 for Windows and $0.062 for a Mac, read on 23 December 2026.

| Build | Usually takes | Counts as about |
|---|---|---|
| Windows trial or release | 5 to 8 minutes | 8 to 14 minutes |
| iPhone app | 5 to 7 minutes | 53 to 74 minutes |

Both workflows were switched off on 23 December 2026, because most of that month's minutes were gone. Switch one on under Actions before starting it, and only when the [minutes left](https://github.com/settings/billing) cover it. Branches made before that day still build the iPhone app on every push while its workflow is on, so merge `main` into them first.
