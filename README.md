# Stickman story videos: a skill for Claude

Type one idea. Get a finished animated stickman video with narration, character voices, word-by-word captions, crowds, shadows, camera moves, music and sound effects.

![Frames from videos made with this skill](demo/preview.jpg)

**Demos:** [The Porch Light, narrated (36 s)](demo/porch-light.mp4) · [The Someday Train (38 s)](demo/last-train.mp4) · [Thin Ice (34 s)](demo/thin-ice.mp4) · [Day One, 16:9 (16 s)](demo/little-sprout.mp4)

## Install

**Claude app or claude.ai**
1. Download **[stickman-shorts.zip](https://github.com/bappy-3/stickman-shorts/raw/main/stickman-shorts.zip)**. Don't unzip it. (GitHub's green "Code > Download ZIP" button gives you a different file that won't install.)
2. In Claude's settings, open Skills and upload the zip.
3. Allow code execution and package installs in Claude's settings. The narrator needs them on the first run.

**Claude Code**

Type these two commands inside Claude Code, one at a time:
```
/plugin marketplace add bappy-3/stickman-shorts
/plugin install stickman-shorts@bappy-3
```
If the skill doesn't show up, run `/reload-plugins` or restart Claude Code.

## Use

> Make a stickman video about putting things off

Claude asks three things, then makes the video:
1. **Size:** Shorts (vertical 9:16) or normal video (horizontal 16:9)
2. **Length:** 30 sec, 1 min, 1.5 min, 2 min or custom
3. **Voice:** narrated or silent

You get `video.mp4`, `cover.jpg` and a caption for your post.

## What's inside

- **Story formula:** hook, noticing, resistance, cost, action, payoff
- **Built-in narrator:** 14 voice styles that run offline, with no API key (English only)
- **Captions:** words appear as they are spoken, with highlights; actions and effects can land on a word
- **Stickman rig:** 38 actions, 14 faces, clothes, accessories with trailing scarves and capes
- **Look:** thick outlines, cel shading, rim light, shadows that follow the pose, parallax skylines, glow and particles
- **Crowds:** hundreds of people who can react in a wave
- **World:** 10 places, 21 props, 6 moods that can fade into each other
- **Sound:** 34 effects, 6 music styles and ambience, all synthesised while rendering. Footsteps land with the feet
- **On screen:** title cards, hanging signs, speech bubbles, end card
- **Low token use:** Claude writes one short story file and the bundled engine does the rest

## Run it without Claude

```bash
python3 stickman-shorts/scripts/make.py stickman-shorts/examples/last-train.json --render
```

It needs Python 3.9+ and Chrome, Edge, Brave or Chromium. The first run downloads the voice engine (numpy, onnxruntime) and, if needed, ffmpeg from PyPI into `~/.cache/stickman-shorts`. It has been tested on macOS. If something breaks on another system, please [open an issue](https://github.com/bappy-3/stickman-shorts/issues).

## Contributing

Free and open source, and help is welcome. Read the [contributing guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## License

Free to use, change and share, including in videos you earn money from: [MIT](LICENSE). The third-party parts below keep their own licenses, included with the files.

## Credits

- [Kitten TTS 2 Nano](https://huggingface.co/KittenML/kitten-tts-2-nano) by KittenML (Apache 2.0)
- [Montserrat](https://github.com/JulietaUla/Montserrat) font (SIL Open Font License)
