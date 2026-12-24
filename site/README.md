# The website

The marketing page: plain HTML, CSS and JavaScript, with no trackers, cookies or outside requests. Follow `DESIGN.md` in the main folder for its look.

```
npm install
node site/build.mjs
```

That fills `site/dist`. On 23 December 2026 the owner asked for it to go onto legroom.me, on Cloudflare, which the owner connected to this repository. Cloudflare builds it on its own machines, so it uses no GitHub build minutes. **Everything merged into `main` goes live**, so treat a change here as public. Its build command is `npm run website`, which tests the site first, its deploy command `npx wrangler deploy`, and `wrangler.jsonc` in the main folder says which files to serve. Keep builds of other branches off. Merging starts a build by itself. The result shows as a tick or cross beside the commit on GitHub, with a link to Cloudflare's log.

- `_headers` stops outside scripts and Cloudflare's own analytics. It can't stop cookies: keep Bot Fight Mode, Under Attack mode, challenge rules, Web Analytics and Network Error Logging off in Cloudflare, or the "no cookies" words stop being true. On 23 December 2026 the live site set no cookies and sent no `NEL` or `Report-To` header, Bot Fight Mode was off and Always Use HTTPS was on. No challenge or analytics script appeared, but the settings for Under Attack mode, challenge rules and Web Analytics weren't opened. Check the live headers again after changing `_headers` or any of these settings. Change `privacy.html` if the host, the contact address or the analytics change.
- The web address, contact address and owner's name are at the top of `build.mjs`. Never put a personal email address there.
- The scores in the science section are built from the ratings in `shared/science.js`, so the lists and numbers follow the apps. The four examples are written by hand: change them with their rule. Don't say every rule is backed by science, because some are our own judgement.
- Name other companies in plain text beside our own icons, never with their logos, and check their terms on using the name too. Checked 24 December 2026: [Microsoft](https://www.microsoft.com/en-us/legal/intellectualproperty/trademarks) needs a licence for its icons. [WHOOP](https://developer.whoop.com/api-terms-of-use/) (5.2) needs written approval to be named at all, so don't. [Polar](https://www.polar.com/en/legal/polar-api-agreement) (7.3, 7.4) can be named to say what works together, but needs written consent for marketing. intervals.icu (11.1) allows its name and logo for a real integration.
- `sample.js` is a made-up rider's week. The build adds the app's own `shared/engine.js`, so the page always shows what the app would really plan.
- The working name for the alpha is LegRoom, with a capital R so nobody reads "Le Groom". Keep "training planner" beside it, because an app with a similar name exists. The name is `NAME` in `build.mjs`, and `%NAME%` in the pages. `%MARK%` is the logo, a bold Leg and a lighter Room.
- `img/` holds real screens of both apps with made-up data, in light and dark. Replace them when the apps' look changes. Never use a real rider's data.
- The lines under the week come from `links` in `shared/engine.js`. Don't fake them: a thick line must mean that input really changed the day.
- `test/site.test.js` checks that every button on the sample week moves something and that the page loads nothing from outside.
- Before changing the words about data, services, health or availability, check `docs/compliance.md` and run the `compliance` agent.
