# Ride Planner website

The marketing page: plain HTML, CSS and JavaScript, with no trackers, cookies or outside requests. Follow `DESIGN.md` in the main folder for its look.

```
npm install
node site/build.mjs
```

That fills `site/dist`, which works on any static host. It isn't online, and putting it online needs the owner's yes.

- `sample.js` is a made-up rider's week. The build adds the app's own `shared/engine.js`, so the page always shows what the app would really plan.
- The product name isn't settled. It is `NAME` in `build.mjs`, and `%NAME%` in `index.html`.
- There are no pictures of the apps yet. Add real screens, with made-up data in light and dark, once both apps have the new look. Never use a real rider's data.
- The lines under the week come from `links` in `shared/engine.js`. Don't fake them: a thick line must mean that input really changed the day.
- `test/site.test.js` checks that every button on the sample week moves something and that the page loads nothing from outside.
- Before changing the words about data, services, health or availability, check `docs/compliance.md` and run the `compliance` agent.
