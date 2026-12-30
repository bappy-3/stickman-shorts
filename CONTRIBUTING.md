# Contributing

Thanks for helping. Bug reports, new scenery, props, actions, sounds, better example stories, fixes for Windows or Linux and clearer docs are all welcome. By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ideas and bugs

[Open an issue](https://github.com/bappy-3/stickman-shorts/issues/new/choose). For a large change, open one before writing code so we can agree on the approach.

## What is where

| Path | What it is |
|---|---|
| `stickman-shorts/SKILL.md` | The instructions Claude follows |
| `stickman-shorts/engine/film.js` | Story parsing, timeline, camera, effects, on-screen text, frame loop |
| `stickman-shorts/engine/actors.js` | Stickman rig, actions, faces, accessories, shadows |
| `stickman-shorts/engine/world.js` | Projection, moods, drawing primitives, props, sets |
| `stickman-shorts/engine/audio.js` | Sound effects, ambience, music, mix |
| `stickman-shorts/scripts/make.py` | The Python driver: browser, checks, ffmpeg |
| `stickman-shorts/scripts/narrate.py` | Speaks the lines and fits shot lengths to them |
| `stickman-shorts/scripts/voice.py`, `voice/` | The offline narrator and its model |
| `tools/` | Checks and zip building |

Every frame is a pure function of time, so frames can render in any order and on several workers. Don't keep state between frames and don't use `Math.random()`; use `hash()`.

## Add something

- **Action:** a function in `ACT` in `actors.js`
- **Prop:** a draw function in `world.js`, listed in `PROPS` (and `PROP_H` if it is tall)
- **Set:** an entry in `SETS` in `world.js`
- **Sound:** an entry in `SFX` in `audio.js`

Then add its name to the list in `SKILL.md`, or Claude won't know it exists.

## Set up

You need Python 3.9+, Chrome (or Edge, Brave, Chromium) and Node 18+ for the syntax check.

1. Fork the repository and clone your fork.
2. Create a branch: `git checkout -b my-change`
3. Try your change on an example:
   ```bash
   cp stickman-shorts/examples/last-train.json story.json
   python3 stickman-shorts/scripts/make.py story.json
   ```
   Look at `story_video/sheet.jpg`. Add `--render` to make the video.
4. Before opening a pull request, run `python3 tools/check.py`

## Rules

- Keep it free and offline: no paid services, API keys, tracking or network calls while making a video.
- Keep it kid-safe: tension is fine, gore is not.
- Only add work you made yourself or that has a license that allows it, and include that license. No copied characters, copied videos or copyrighted music.
- Keep `SKILL.md` short. Claude reads all of it every time, so every line costs tokens.
- Don't commit videos or the `.zip` file: the maintainer rebuilds them.

## Pull requests

Keep each one about a single change. Say what you changed, how you tested it and on which system. For anything you can see, attach a screenshot or the preview sheet. An automatic check runs on every pull request.

Your contribution is released under the [MIT License](LICENSE).

## For the maintainer: releasing

1. Run `python3 tools/build_zips.py` and commit the zip.
2. Add a line to [CHANGELOG.md](CHANGELOG.md).
