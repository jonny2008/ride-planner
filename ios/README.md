# LegRoom for iPhone

A native app (SwiftUI, iOS 17 or later) that plans on the phone itself. The computer doesn't need to be on.

It runs the same planning, connection and AI-sharing code as the computer version. `core/build.mjs` packs `server/` and `shared/` into one script, and the app runs that script inside itself. So a change to the rules is made once and reaches both.

| Folder | What is in it |
|---|---|
| `core/` | Packs the shared code. `shims/` holds small stand-ins for what a phone doesn't have, and `check.mjs` tests the result |
| `RidePlanner/Core/` | Runs the packed code and gives it a database, network, keychain and calendar |
| `RidePlanner/Screens/` | The screens |
| `RidePlanner/Resources/Fonts/` | Newsreader and Figtree, cut from the `@fontsource-variable` packages to the weights in use, with their licences |

## What differs from the computer version

- Commitments come from the iPhone's calendar, which can hold Outlook, Google and iCloud accounts. No calendar links are needed.
- Keys are in the iPhone's keychain. The plan and rides are left out of iCloud backups, because they include sleep and heart data.
- Garmin and intervals.icu connect here. Polar and WHOOP don't yet, because they sign in by sending a browser back to a computer.
- **Settings, Sync with your computer** keeps one plan on both, over your own Wi-Fi. See "The same plan on your iPhone" in the main README. It uses the camera to scan the code and asks to find devices on your network.
- Without sync, a plan can still be brought over once with **Download my data** on the computer.
- The app asks before the first message to each AI company.

## Put it on an iPhone

GitHub builds the app on a Mac when someone starts the **iPhone app** workflow (`.github/workflows/iphone.yml`). One build uses about 70 of the 2,000 free minutes a month, so start it only when you need the app or its pictures. The newest unsigned `RidePlanner.ipa` is on the draft release "iPhone app, newest build". Apple needs every app to be signed by an account, and there are two ways:

| | Free Apple account | Apple Developer Program |
|---|---|---|
| Cost | Nothing | 99 US dollars a year, or the local price |
| Lasts | 7 days, then it must be signed again | 90 days for each TestFlight build |
| How | [Sideloadly](https://sideloadly.io) on a Windows PC | TestFlight on the iPhone, with updates |
| Limit | 3 apps from this kind of install on one iPhone | |

With Sideloadly: install it and Apple's own iTunes and iCloud (from Apple's website, not the Microsoft Store), connect the iPhone by cable, drop `RidePlanner.ipa` in, enter an Apple account and press Start. On the iPhone, trust the account in Settings, General, VPN & Device Management, and turn on Developer Mode in Settings, Privacy & Security. Sideloadly is not made by Apple and asks for the Apple account's password, so a separate Apple account is safer. It can sign the app again by itself while the PC and iPhone are on the same Wi-Fi.

Keep using the same Apple account when signing again, or the app starts empty.

## Work on it

```
npm ci && cd ios/core && npm ci && npm test   # on any computer
open ios/RidePlanner.xcodeproj                 # on a Mac, after the line above
```

The workflow also runs the app in a simulator with made-up data (`Core/Demo.swift`, left out of the installed app) and keeps pictures of each screen in `pictures.zip`.

The name people see is `INFOPLIST_KEY_CFBundleDisplayName`. The project, its files and the bundle identifier `app.rideplanner.ios` keep the first name, because a new identifier would install as a separate, empty app.

The iPhone app has its own version number, in `core/package.json` and in the Xcode project (`MARKETING_VERSION`).

The look follows `DESIGN.md`, and `Screens/Style.swift` holds its colours, type and buttons.
