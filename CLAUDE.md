# Working on LegRoom

Read `README.md` for how the app works and how to run it. `npm test` runs every test.

## How the owner wants work done

- Ask as little as possible. Make the sensible choice, do the work, and say what you chose.
- Ask only when a step can't be undone, costs money, shares something outside the project, or changes what the app is for. Put everything into one question.
- Before pushing a change to connected services, AI requests, stored or exported data, updates, distribution, or wording about data or health, run the `compliance` agent on it. `docs/compliance.md` lists the rules and open gaps. Fix what the change introduces, and add any older gap it finds to the list.
- Run the tests before pushing. Raise the version in `package.json` for each version handed over, and name it in the commit message. Pushing builds nothing. GitHub builds are started by hand and must stay inside the free minutes, so check with `npm test` first and see "Builds and free minutes" in `README.md`.

## Rules to keep

- Never commit keys, calendars, rides or other personal data. Test data is made up.
- The planning rules in `shared/engine.js` build the week. The AI only suggests changes, and the rider presses Apply.
- Garmin data goes to an AI only when the rider has switched it on for that company, and never to a service marked `garmin: false` in `server/providers.js`. The server checks this before every request.
- Never use Garmin data to test, evaluate or train an AI.
- Every other connected service follows the same rule, for its own switch. `server/sources.js` lists them. A service marked `ai: 'never'` only shapes the plan. Check a service's current terms on AI before adding it.
- Anything saved from a service's data, such as an accepted FTP estimate, remembers its source and goes through `stateFor` in `server/sources.js` before an AI sees it.
- No credit to Claude in commits, pull requests, releases or the website: no co-author lines, session links or "Generated with" lines. Commit with `jonny2008 <46297198+jonny2008@users.noreply.github.com>` as the author. What the app and website say about the AI they use, and what it is sent, stays.
- Never put a GitHub token or any other key in the app. The rider adds their own update key.
- Keep Electron code in `electron/`. The iPhone app runs `server/` and `shared/` too.
- No Strava data. Its terms don't allow AI use. That includes Strava data arriving through another service or in a file Strava made.
- Don't host the app for other people. Garmin personal keys are for their owner only.
