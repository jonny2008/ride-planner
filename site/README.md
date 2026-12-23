# Ride Planner website

The marketing page: plain HTML, CSS and JavaScript, with no trackers, cookies or outside requests. Follow `DESIGN.md` in the main folder for its look.

```
npm install
node site/build.mjs
```

That fills `site/dist`, which works on any static host. It isn't online, and putting it online needs the owner's yes.

- `sample.js` is a made-up rider's week. The build adds the app's own `shared/engine.js`, so the page always shows what the app would really plan.
- `img/` holds screens of the app with made-up data, for light and dark. Retake them when the app's look changes, and never use a real rider's data.
- `test/site.test.js` checks that every button on the sample week moves something and that the page loads nothing from outside.
- Before changing the words about data, services, health or availability, check `docs/compliance.md` and run the `compliance` agent.
