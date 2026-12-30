"""Speaks every "say" line and fits the shot lengths to the speech."""
import hashlib
import json
import os
import re
import wave

SR = 24000
LINE = re.compile(r'^(?:@([\d.]+)\s+)?(?:(crowd:\w+|[\w#]+):\s+)?(.+)$', re.S)
LEAD, GAP, TAIL = .2, .18, .35


def parse(story, notes):
    """-> per shot, a list of {who, text, at} dicts. A line without "name:" is the narrator."""
    cast = story.get('cast', {})
    shots = []
    for number, shot in enumerate(story['shots'], 1):
        say = shot.get('say') or []
        lines = []
        for part in [say] if isinstance(say, str) else say:
            match = LINE.match(str(part).strip())
            if not match:
                continue
            at, who, text = match.groups()
            who = who or 'narrator'
            if who != 'narrator' and who not in cast and not who.startswith('crowd'):
                notes.append('shot %d: speaker "%s" is not in cast' % (number, who))
            lines.append({'who': who, 'text': re.sub(r'\s*[\u2014\u2013]\s*', ', ', text).strip(), 'at': None if at is None else float(at)})
        shots.append(lines)
    return shots


def role_of(story, who, roles):
    if who == 'narrator':
        role = story.get('voice', 'narrator')
    else:
        spec = story.get('cast', {}).get(who, '')
        match = re.search(r'voice:(\w+)', spec)
        role = match.group(1) if match else 'kid' if re.search(r'\bkid\b', spec) else 'man'
    return role if role in roles else None


def estimate(text, speed):
    """Reading time and word timings when there is no voice."""
    clock, words = 0.0, []
    for word in text.split():
        end = clock + (.14 + .05 * len(word)) / speed
        words.append([word, clock, end])
        clock = end + (.22 if word[-1] in '.!?,' else .02)
    return clock, words


def speak_all(story, shots, work, speed, notes):
    """Fills d (seconds), words and file on every line."""
    silent = str(story.get('voice', 'narrator')).lower() == 'none'
    voice = None
    if not silent:
        import numpy as np
        from voice import Voice, ROLES
        os.makedirs(os.path.join(work, 'v'), exist_ok=True)
    for lines in shots:
        for line in lines:
            plain = line['text'].replace('*', '')
            if silent:
                line['d'], words = estimate(plain, speed)
            else:
                role = role_of(story, line['who'], ROLES)
                if not role:
                    notes.append('unknown voice for "%s" (use %s)' % (line['who'], ' '.join(ROLES)))
                    role = 'narrator'
                key = hashlib.sha256(json.dumps([plain, role, round(speed, 3), story.get('pron'), ROLES[role]]).encode()).hexdigest()[:16]
                base = os.path.join(work, 'v', key)
                if not os.path.exists(base + '.json'):
                    voice = voice or Voice(story.get('pron'))
                    audio, words = voice.say(plain, role, speed)
                    with wave.open(base + '.wav', 'wb') as out:
                        out.setparams((1, 2, SR, 0, 'NONE', ''))
                        out.writeframes((audio * 32767).astype('<i2').tobytes())
                    with open(base + '.json', 'w') as f:
                        json.dump([len(audio) / SR, [[w, float(a), float(b)] for w, a, b in words]], f)
                with open(base + '.json') as f:
                    line['d'], words = json.load(f)
                line['file'] = 'v/%s.wav' % key
            # *starred words* are highlighted in the captions
            on, marked = False, []
            for (word, a, b), raw in zip(words, line['text'].split()):
                opens, closes = raw.startswith('*'), raw.rstrip('.,!?;:"\'').endswith('*')
                on = on or opens
                marked.append([word, a, b, on])
                on = on and not closes
            line['words'] = marked


def place(shot, lines):
    """Start time of each line inside its shot; returns the length the speech needs."""
    clock = LEAD
    for line in lines:
        line['start'] = clock if line['at'] is None else line['at']
        clock = line['start'] + line['d'] + GAP
    return clock - GAP + TAIL if lines else 0.0


def narrate(story, work, notes):
    """Sets shot "t" and shot "lines". Keeps the promised "length" when there is one."""
    shots = parse(story, notes)
    if not any(shots):
        return
    want = float(story.get('length') or 0)
    speed = 1.0
    for attempt in range(2):
        speak_all(story, shots, work, speed, notes)
        need = [place(s, l) for s, l in zip(story['shots'], shots)]
        base = [max(.8, float(s.get('t') or (0 if l else 3)), n) for s, l, n in zip(story['shots'], shots, need)]
        total = sum(base)
        if attempt or not want or total <= want * 1.02:
            break
        speed = min(1.18, total / want)
    spare = want - total if want else 0
    if spare < 0:  # first take back pauses the story did not strictly need
        floor = [max(.8, n) for n in need]
        slack = sum(b - f for b, f in zip(base, floor))
        if slack > 0:
            cut = min(1.0, -spare / slack)
            base = [b - (b - f) * cut for b, f in zip(base, floor)]
    elif spare > 0:
        base = [b * (1 + spare / total) for b in base]
    total = sum(base)
    words = sum(len(l['text'].split()) for ls in shots for l in ls)
    if want and total > want * 1.05:
        notes.append('TOO LONG: %.0fs of video for a "length" of %.0fs. Cut about %d of %d words.' % (total, want, round((total - want) * 2.4), words))
    if want and words < want * 1.2:
        notes.append('very few words (%d) for %.0fs: aim for about %d' % (words, want, round(want * 2)))
    for shot, lines, length in zip(story['shots'], shots, base):
        shot['t'] = round(length, 3)
        shot['lines'] = lines
