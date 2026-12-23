# Ride Planner design

The website (`site/`) and the app share one look. It comes from the app: a pink jersey, near-black plum ink and red for hard efforts. This file isn't based on other sites.

## Colour

Every colour has a light and a dark value, set as CSS variables in `site/style.css`.

| Name | Light | Dark | Used for |
|---|---|---|---|
| `--pink` | `#f8a8c6` | `#58193b` | The main field: hero and closing band, full width |
| `--ink` | `#22101c` | `#fbeaf2` | Text, easy rides, main buttons |
| `--hard` | `#c4102f` | `#ff6078` | Hard sessions and focus rings only. Never decoration |
| `--pale` | `#fdeaf2` | `#2a1a25` | Second field, and days that just changed |
| `--bg` | `#ffffff` | `#180f16` | Page ground |
| `--mute` | `#6b5563` | `#c3a9b8` | Small text on `--bg` and `--pale`. On pink use `--ink` |

Red means a hard session, ink means an easy one, and see-through ink means the rider is busy. Keep those meanings everywhere.

## Type

- **Sofia Sans Condensed 800**: headings, day names and big numbers. Line height 0.95 to 1.05, sentence case.
- **Sofia Sans**: everything else. Body 18px on the website and 16px in the app, small text 15px, lines up to 62 characters.
- Website sizes: 15, 18, 21, 26, 34, clamp(36 to 60), clamp(46 to 108).

## Space and shape

- Steps of 4px. Sections are 72 to 128px apart. Content is up to 1240px wide with gutters of at least 20px.
- Sections are full-width fields of colour, left aligned. No floating cards or shadows.
- Radius: 4px for bars, 8px for controls, 14px for pictures.

## Parts

- **Week board**: seven rows from 06:00 to 22:00. Rides slide to their new place when the week changes. This is the one bold element on a page.
- **Session shape**: bars whose width is time and height is effort.
- **Buttons**: ink fill for the main action, ink outline for toggles, filled when on. At least 44px tall.
- **Pictures**: real screens of the app with made-up data. No stock photos, icons in circles or device frames.

## Words

Plain and specific. Say what happens. Don't promise a service, price or date that isn't settled, and make no medical claims.
