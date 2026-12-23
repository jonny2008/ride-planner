# Design guide

One look for the website (`site/`), the Windows app (`public/`) and the iPhone app (`ios/`). Johnny chose it on 23 December 2026: calm and light, with thin lines that show why today's session was picked. [The mock-ups](https://claude.ai/artifact/KRgNndXstZvQYKrqjqYtK3) are private to Johnny. The bottom row is the chosen one.

The website and the Windows app have it now. The iPhone app gets it next, in its own change.

## The idea

- **Calm.** White space, large serif headings, one green. If a screen feels busy, take something away before adding a box.
- **Real content.** Show the week, the session and the reasons. No stock photos, slogans or decoration.
- **It explains itself.** The connection lines are the one memorable thing. Use them once on a screen.
- **Nothing that says "AI".** No glowing dots, neon on black, gradients, sparkles or code-style labels.

## Colour

| Name | Light | Dark | Used for |
|---|---|---|---|
| `bg` | `#fbfcfb` | `#0e1614` | Page ground |
| `ink` | `#17453b` | `#e3eee9` | Text, main buttons, the lines |
| `mute` | `#50665f` | `#a3b8b0` | Second-level text |
| `hard` | `#17453b` | `#8ccdb2` | Hard sessions. Text on it is `#fff`, or `#0e1614` in dark |
| `easy` | `#cfe0d8` | `#2d5246` | Easier sessions |
| `busy` | `#edf1ef` | `#1d2926` | Calendar commitments |
| `pale` | `#f0f5f2` | `#131e1b` | Second ground, and things that just changed |
| `line` | `#dce4e0` | `#2c3a35` | Thin rules |
| `band` | `#17453b` | `#12382f` | One full-width green field on a page. Text on it is white, second-level text `#cfe0d8`, quiet shapes `#5e8479` |

- Strong green is hard, soft green is easier, grey is the calendar. Keep those meanings everywhere, and always put the session's name beside the colour.
- There is no red. Say a clash or an error in words, with an icon if it needs one. A chart that needs a second line uses `ink` and `#b8792a` (`#e0a95c` in dark).

## Type

- **Newsreader** (medium, 500): page titles, session names, section headings and day names. Never below 20px.
- **Figtree**: everything else, and every number that has to be read or compared. Weight 400, 600 for labels and buttons.
- Website: headings clamp(42 to 64) and clamp(32 to 46), body 18px. Apps: session name 40 to 52, section headings 24 to 30, body 16 or 17. Nothing below 13px.
- Sentence case. No capitals for labels, no second colour inside a heading.
- Both fonts are free (SIL Open Font License) and come with the npm packages `@fontsource-variable/newsreader` and `@fontsource-variable/figtree`. Ship their licence files with them. The iPhone app should scale both with the reader's text size.

## Space and shape

- Steps of 4px. Left aligned. Sections are separated by space and thin rules, not by boxes.
- Radius: 4px for bars, 8px for buttons and fields, 14px for the few real panels, such as the chat in the apps.
- No shadows. Buttons are at least 44px tall: filled `ink` for the main action, outlined for the rest.

## The connection lines

They answer "why this session?". Each input (calendar, sleep, HRV, legs, the last seven days, weather) is a label with a dot. A curve runs from each dot to one point beside today's session.

- The data is `links(week, plan)` in `shared/engine.js`, and `links` in the answer from `/api/plan`. Each has `name`, `text` and `turned`. It is `null` when there is nothing to explain: a fixed session, a ride already done, an event day or another week. Then show no lines.
- `turned` is worked out by planning today again with an ordinary value in that input's place. Never choose the thick line any other way.
- Nothing turned: every line is 1.75px in `ink`.
- Something turned: those lines are 3.5 to 4px in `ink`, and the rest fade to `#a9c4b8` (`#3f6357` in dark). Say it in words too: "The thick line shows what changed today: sleep."
- When a sleep or HRV figure came from a service, name the service beside it (`check.from` in the same answer). Garmin asks for this.
- An input that isn't known isn't shown. Don't fill it in.
- The labels are real text for screen readers, and the drawing is hidden from them. Lines may ease from thin to thick when an answer changes, and not when the reader asks for less motion.
- The full reasons, with their links to the Science page, stay one step away.

## Parts

- **Week, wide**: a column for each day, 06:00 to 22:00 downwards, as in a calendar. Rides slide to their new place.
- **Week, narrow**: a row for each day, with its name and session above a bar.
- **Session shape**: bars whose width is time and height is effort, in `hard` and `easy`.
- **Short question**, such as how a ride went: a heading, one line of text, a row of outlined buttons with the chosen one filled, and a small note. No box around it.
- **Icon**: `site/icon.svg`, three lines meeting at a point. It works with any name.

## Words

Plain and specific. Say what happens. Don't promise a service, price or date that isn't settled, and make no medical claims. The product name is LegRoom, one word with a capital R, everywhere it is plain text. As a logo, in Newsreader, "Leg" is 700 and "Room" is 400, in one colour. The owner chose this on 23 December 2026 after someone read "Legroom" as "Le Groom". Keep it in one place in each app, because it could still change.
