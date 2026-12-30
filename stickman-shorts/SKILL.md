---
name: stickman-shorts
description: Makes finished, ready-to-upload animated stickman story videos, vertical Shorts/Reels or horizontal YouTube size (MP4 with cel-shaded stickmen, spoken narration and character voices, word-by-word captions, pose-matched shadows, crowds, camera moves, title cards, speech bubbles, hanging signs, music and sound effects) from a one-line idea. Use this whenever someone wants a stickman video, stick figure animation, motivational / discipline / mindset reel, moral story short, or an animated TikTok/Reel/Short with a hook and twist, even if they only say "make a video about..." and never mention the skill. Also use it for ideas, scripts or edits for such videos.
---

# Stickman story videos

You write one small `story.json`. The bundled engine does everything else: drawing, acting, shadows, camera, sound, MP4. Do not read or edit files in `engine/` or `scripts/`; everything you need is on this page.

## 1. Ask size, length and voice first
Ask all three in one message (use the question tool if there is one). Skip what the user already told you; "short", "reel" or "TikTok" means Shorts.
1. **Size:** Shorts, vertical 9:16 (recommended) or normal 16:9 → `"format":"shorts"` / `"normal"`
2. **Length:** 30 sec · 1 min · 1.5 min · 2 min · custom → the shot `t` values must add up to it
3. **Voice:** narrated (recommended, English only) or silent (text and effects only) → silent is `"voice":"none"`
No idea given? Ask for it too, and offer to surprise them. Then work without further questions.

## 2. Write the story
The picture tells it; words add what it cannot show.

| beat | share | job |
|---|---|---|
| hook | 0-10% | `card` + `sign`, the strange situation already visible |
| notice | 10-35% | Only the hero sees what is wrong |
| resist | 35-55% | The others say why they will not move |
| cost | 55-70% | It starts to happen. Someone is nearly lost |
| act | 70-90% | The hero does one big physical thing |
| payoff | 90-100% | `end` line, or loop back to the first image |


| length | shots | narrated words | beyond 30 s |
|---|---|---|---|
| 30 s | 7-9 | 60-70 | one pass through the beats |
| 60 s | 14-17 | 125-140 | a second attempt in `resist` and `cost` |
| 90 s | 21-25 | 190-210 | two waves of cost and action, 2 sets |
| 120 s | 28-33 | 255-280 | three waves, 2-3 sets, a new surprise every 20 s |

Custom: about one shot per 4 s and 2.2 words per second.

- One metaphor you can draw (waiting for a train that never comes, a floe cracking under sofas). One hero, one crowd, one side character at most.
- Card: two lines of 3-4 words, `/` splits them. Sign: the excuse or the clock, 1-4 words.
- Narrate for the ear: 5-10 word sentences, present danger, no describing what is plainly on screen. Open with a hook line, never a greeting.
- Characters speak in bubbles: under 34 characters, only for moments that matter. Silent videos: a bubble about every 8 s and no narrator lines.
- `*word*` turns a caption word yellow: one per sentence at most.
- Turn the `mood` at the turning point (warm `dusk` > cold `night`, or `day` > `dark` > `red`), and switch `music` with it.
- Invent original characters and plots. Do not copy an existing video or character. Keep it kid-safe: tension yes, gore no.

## 3. story.json
Read `examples/last-train.json` once if you have not used this skill in the conversation; it is a complete 38 s film.

```json
{"title":"...","format":"shorts","length":60,"set":"station","mood":"dusk","music":"calm",
"cast":{"mo":"hero scarf#ffc93c voice:man","old":"person beanie#8a90a8"},
"shots":[
{"t":3.5,"card":"THEY ALL WAITED/FOR SOMEDAY.","sign":"NEXT TRAIN: SOMEDAY",
 "who":{"crowd:waiting":"bench 4x22 at=-3.4,2.2 gap=2.3,2.4 phone +phone closed","mo":"-.4,0 phone +phone","bench":"-.25,0"},
 "cam":"wide mo push | @1.8 full mo"},
{"t":4,"say":["They had waited *so long*.","old: I said that too."],
 "who":{"crowd:waiting":"","mo":"| @too worried look:old","bench":"","old":"-3.2,0 sit sad"},"cam":"mid mo | @2.1 mid old mo","sfx":"heartbeat@1"}],
"post":"Caption\n\nQuestion for comments?\n\n#stickman #mindset #shorts"}
```

**say:** `"Plain text"` is the narrator (captions), `"name: text"` is a character (voice, lips, bubble); a list plays in order. A shot grows to fit its speech, so `t` is only needed for silent shots or extra holds.

**Shot fields:** `t` seconds · `who` · `cam` · `say` · `card` · `sign` · `end` (+ `button`, default FOLLOW, `false` hides) · `set` `mood` `music` (carry over) · `sfx` `fx` as `name@seconds` · `"cut":true`
Top level: `length` (what the user picked; the engine paces the video to it) · `voice` = narrator voice or `none` · `pron` `{"Zyx":"zicks"}` for names · `accent` colours the card's second line, `cover` = the second used for `cover.jpg`.

**Time:** `@1.5` is seconds from the start of that shot; `@word` is the moment that word is spoken in that shot. Sync actions, cuts and effects to words. `|` changes something mid-shot; every later segment starts with `@`.

**who** lists everyone and everything visible; leave it out to keep the same. `""` = carry on as before.
- Position `x,z` (or `x,y,z`): x = screen right, z = away from camera. A person is 1.8 tall. Keep the hero near 0,0. `a>b` moves during that segment: `0,0>6,0 run`. A walking person faces where they go.
- `face:right|left|front|back`, `look:name`, `s1.3` size, `+phone` / `-`, `gone`
- **actions** idle stand walk run sneak march push carry sit phone scroll sleep wake lie fall trip getup kneel crouch reach pull climb hang wave point shout cheer jump cry sad think shrug scared gasp stretch hug water dig
- **emotions** neutral happy grin sleepy closed worried shock angry sad cry determined blank dizzy love

**cast:** `hero` (bright, rim-lit) or `person`, then `kid` `giant` `skin#hex` `s1.2`, clothes `shirt#hex` `pants#hex`, `voice:name` and any of `scarf cap beanie nightcap crown hardhat bow tie cape glasses hair ponytail bun bag`, each may take `#hex`. Give the hero one bold colour nobody else wears.

**crowd** (name starts with `crowd`): `"[seat] COLSxROWS at=x,z gap=dx,dz action emotion"`. Columns run along x, rows go away from camera. Start it beside and behind the hero (`at=-3.4,2.2`) so it shows in frame. Later segments change them: `"| @1.4 stand shock wave=.08"` (wave = they react one after another), `move=2.6,0` walks or runs them. Repeating the size restarts the crowd.

**props** (keys in `who`, `bench#2` for a second one, `#hex` colours): bed bench chair desk sofa bell tree deadtree lamp door ladder clock crate rock candle fire sprout train flag bucket gear
Verbs: `ring` (bell) `open` (door) `grow` (tree, sprout) `spin` (clock)
Sitting reads best sideways: `sit face:right` with the bench or sofa at the person's x + .15. Chair, desk and bed go at the person's x. Sleeping in bed: same position, `sleep` then `wake`.

**cam:** size + target(s) + angle + move: `mid mo old low push`
sizes `xclose close mid full wide epic` · angles `iso front side low high top behind` · moves `push pull orbit crane static shake`
The camera glides between segments; add `cut` for a hard cut. Change something every 2-4 s. Use `epic` or `wide high` once to reveal the scale.

**set** conveyor rooftop station street field mountain room bridge ice void
**mood** dusk night dawn day dark red (`"dusk>night"` changes during the shot)
**music** calm hopeful tense dark sad epic none
**voices** narrator narrator2 hype boy girl kid man woman grandma monster whisper ghost robot tiny
**fx** blur thread:a:b flash fadein fadeout black red shake speed rain snow embers dust leaves confetti hearts lightning slowmo `circle:name`
**sfx** whoosh boom hit riser bell ding chime magic pop click step jump land thud crash crack creak knock splash thunder rumble heartbeat tick alarm snore yawn gasp grunt cry cheer murmur wind glitch fail

Already automatic: footsteps in time with the legs, bubble pop and voice babble, captions, lips moving, boom on the card, whoosh on cuts, bell / door / trip sounds, ambience for the set, music ducking. Add only what is special to your story.

## 4. Preview, then render
```bash
python3 SKILL_DIR/scripts/make.py story.json            # checks + sheet.jpg
python3 SKILL_DIR/scripts/make.py story.json --render   # video.mp4, cover.jpg, post.txt
```
1. Fix every `FIX:` line in one edit, then preview again.
2. Look at `sheet.jpg` once: does frame 1 grip with the sound off, is the hero in frame and unobstructed, does the turn read? Fix what fails. `--stills 4.5,12` shows single frames full size.
3. Render: about 3-5 minutes per 40 s on a laptop, so 10-15 minutes for 2 minutes. The first narrated run installs the voice engine from PyPI; nothing is sent to any other service. If it warns that narration is off, tell the user to allow package installs. If commands time out, add `--budget 240` and repeat while it prints `PAUSED`.
4. Give the user `video.mp4`, `cover.jpg` and the text in `post.txt`. In one line, offer a change of twist, music or length.

For changes, edit only the affected shots and render again.
