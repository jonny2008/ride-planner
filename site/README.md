# The website

The marketing page: plain HTML, CSS and JavaScript, with no trackers, cookies or outside requests. Follow `DESIGN.md` in the main folder for its look.

```
npm install
node site/build.mjs
```

That fills `site/dist`, which works on any static host. It isn't online, and putting it online needs the owner's yes.

- `sample.js` is a made-up rider's week. The build adds the app's own `shared/engine.js`, so the page always shows what the app would really plan.
- The working name for the alpha is Legroom. Keep "training planner" beside it, because an app with a similar name exists. The name is `NAME` in `build.mjs`, and `%NAME%` in `index.html`.
- `img/` holds real screens of both apps with made-up data, in light and dark. Replace them when the apps' look changes. Never use a real rider's data.
- The lines under the week come from `links` in `shared/engine.js`. Don't fake them: a thick line must mean that input really changed the day.
- `test/site.test.js` checks that every button on the sample week moves something and that the page loads nothing from outside.
- Before changing the words about data, services, health or availability, check `docs/compliance.md` and run the `compliance` agent.
