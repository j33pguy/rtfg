# RTFG

**Read The Freaking Glasses** -- a pocket command reference for Even Realities G2.

> glasses are the freaking terminal

by [j33pguy](https://github.com/j33pguy)

## What it is

An [Even Hub](https://hub.evenrealities.com/docs) plugin for the G2 glasses (R1 ring works too)
plus the content it reads. Pick a category, pick a command, read the card.

- **Swipe** move (on a card: previous / next command)
- **Tap** open (on a card: back to the list)
- **Double tap** back (on Home: exit)

Every list page also has a `< Back` row, because lists keep some gestures for the OS.

## Layout

| Path | What |
|------|------|
| `content/<category>.yaml` | the commands, one file per category |
| `tools/build.py` | validates content, writes `dist/pack.json` |
| `dist/pack.json` | the one file the app fetches (committed) |
| `app/` | the G2 app (Vite + TypeScript + Even Hub SDK) |
| `tools/logo.py`, `tools/icon.py` | logo PNG and 24x24 store icon |

The app fetches `dist/pack.json` from `main` on launch and when it comes back to the
foreground, caches it on the phone, and falls back to the cached copy, then to the pack
bundled at build time. Home shows the pack version, plus `cached` or `bundled` when offline.

## Adding commands

Edit or add `content/<category>.yaml`, then:

```sh
python3 -m venv .venv && .venv/bin/pip install -r tools/requirements.txt
.venv/bin/python tools/build.py          # validate + write dist/pack.json
.venv/bin/python -m unittest discover -s tests
```

Commit the YAML and `dist/pack.json` together; CI fails if the pack is stale.
Limits: title 20, cmd 60, say 90, up to 3 example lines of 48, printable ASCII only,
example hosts only `example.com` / `192.0.2.x` / placeholders. Write commands fresh.

## App

```sh
cd app && npm install
npm test               # pagination, navigation, screen limits, pack loading
npm run dev            # http://localhost:5176
npm run simulate       # evenhub-simulator against the dev server
npm run pack           # rtfg.ehpk
```

Logo: `tools/logo.py` renders U+E300 from
[j33pguy/fonts](https://github.com/j33pguy/fonts) (`MesloLGS_NF_Hitchhiker.ttf`) to a 1-bit PNG,
since the glasses can't load fonts (`pip install -r tools/requirements-logo.txt`).
