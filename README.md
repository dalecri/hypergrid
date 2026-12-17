# HYPERGRID

My clip-based beat maker for iPad (touch view) and PC (desk view). Plain HTML, CSS and JavaScript, no build step.

- Live: https://heycristobal.com/hypergrid/
- Knobs: `js/config.js` (tempo, undo size, track names and colours, moods, demo key)
- Look: `css/base.css` (colours), `css/touch.css` (iPad sizes), `css/desk.css` (PC sizes)
- Switch view: ⋯ menu → Switch view (remembered per device)

Scripts load in order (see `index.html`); `js/main.js` starts the app last.
After changing a file, bump `?v=1a` in `index.html` so the iPad doesn't keep an old copy.

Phase 1a: v2 engine + v1 look + touch/desk views + song strip.
