"""Offline narrator: text -> 24 kHz audio + exact per-word timings (Kitten TTS 2 Nano, CPU)."""
import json, os, re
import numpy as np

DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'voice')
SR = 24000
# role -> (voice pack, speed, pitch factor). Pitch is applied by resampling.
ROLES = {
    'narrator': ('danny', 1.12, 1.0), 'narrator2': ('grace', 1.12, 1.0), 'hype': ('max', 1.08, 1.0),
    'boy': ('danny', .98, 1.22), 'girl': ('grace', .95, 1.24), 'kid': ('serena', .95, 1.32),
    'man': ('danny', 1.05, .94), 'woman': ('martha', 1.05, 1.03), 'grandma': ('edith', 1.0, 1.0),
    'monster': ('otis', .8, .8), 'whisper': ('vincent', 1.05, .95), 'ghost': ('iris', .95, .92),
    'robot': ('max', 1.0, .9), 'tiny': ('serena', .9, 1.55),
}
WEAK = {'a': 'ɐ', 'an': 'ɐn', 'the': 'ðə', 'to': 'tə', 'of': 'ʌv', 'and': 'ænd', 'if': 'ɪf', 'you': 'ju', 'it': 'ɪt',
        "it's": 'ɪts', 'is': 'ɪz', 'was': 'wʌz', 'were': 'wɜɹ', 'he': 'hi', 'she': 'ʃi', 'we': 'wi', 'they': 'ðA', 'his': 'hɪz',
        'her': 'hɜɹ', 'him': 'hɪm', 'in': 'ɪn', 'on': 'ˌɔn', 'at': 'æt', 'for': 'fɔɹ', 'from': 'fɹʌm', 'with': 'wɪð', 'as': 'æz',
        'but': 'bʌt', 'or': 'ɔɹ', 'be': 'bi', 'been': 'bɪn', 'are': 'ɑɹ', 'had': 'hæd', 'has': 'hæz', 'have': 'hæv', 'that': 'ðæt',
        'my': 'mI', 'your': 'jʊɹ', 'me': 'mi', 'them': 'ðɛm', 'their': 'ðɛɹ', 'would': 'wʊd', 'could': 'kʊd', 'can': 'kæn'}
ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split()


def num(n):
    if n < 20: return ONES[n]
    if n < 100: return TENS[n // 10] + (' ' + ONES[n % 10] if n % 10 else '')
    if n < 1000: return ONES[n // 100] + ' hundred' + (' ' + num(n % 100) if n % 100 else '')
    if n < 10**6: return num(n // 1000) + ' thousand' + (' ' + num(n % 1000) if n % 1000 else '')
    return ' '.join(ONES[int(c)] for c in str(n))


# rough letter-to-sound for invented names the dictionary does not hold
RULES = [('tion', 'ʃən'), ('ight', 'It'), ('ough', 'O'), ('sch', 'sk'), ('tch', 'ʧ'), ('igh', 'I'), ('ch', 'ʧ'), ('sh', 'ʃ'), ('th', 'θ'),
         ('ph', 'f'), ('ck', 'k'), ('ng', 'ŋ'), ('qu', 'kw'), ('ee', 'i'), ('ea', 'i'), ('oo', 'u'), ('ou', 'W'), ('ow', 'O'), ('ai', 'A'),
         ('ay', 'A'), ('oy', 'Y'), ('oi', 'Y'), ('ar', 'ɑɹ'), ('er', 'əɹ'), ('or', 'ɔɹ'), ('ir', 'ɜɹ'), ('ur', 'ɜɹ'), ('au', 'ɔ'), ('wh', 'w')]
ONE = dict(a='æ', b='b', c='k', d='d', e='ɛ', f='f', g='ɡ', h='h', i='ɪ', j='ʤ', k='k', l='l', m='m', n='n', o='ɑ', p='p', q='k', r='ɹ',
           s='s', t='t', u='ʌ', v='v', w='w', x='ks', y='i', z='z')
LONG = dict(a='A', e='i', i='I', o='O', u='u')


def guess(w):
    w = re.sub(r'(.)\1+', lambda m: m[1] * (2 if m[1] in 'eo' else 1), re.sub('[^a-z]', '', w))
    out, i, stressed = '', 0, False
    while i < len(w):
        for a, b in RULES:
            if w.startswith(a, i): i += len(a); break
        else:
            c = w[i]
            if c == 'e' and i == len(w) - 1 and out: break
            magic = c in LONG and i + 2 == len(w) - 1 and w[-1] == 'e' and w[i + 1] not in 'aeiou'
            b = LONG[c] if magic or (c in 'oiu' and i == len(w) - 1) else 'ə' if c == 'a' and i == len(w) - 1 else ONE[c]
            i += 1
        if not stressed and re.match('[æɛɪɑʌiuAIOWYɔɜ]', b): b, stressed = 'ˈ' + b, True
        out += b
    return out


class Voice:
    def __init__(self, pron=None):
        import onnxruntime as ort
        ort.set_default_logger_severity(3)
        self.s = ort.InferenceSession(os.path.join(DIR, 'model.onnx'), providers=['CPUExecutionProvider'])
        load = lambda f: json.load(open(os.path.join(DIR, f), encoding='utf-8'))
        self.d, self.v, self.p = load('dict.json'), load('vocab.json'), np.load(os.path.join(DIR, 'voices.npz'))
        self.pron = {k.lower(): v for k, v in (pron or {}).items()}

    def ipa(self, w):
        w = w.lower().replace('’', "'").strip("'")
        if w in self.pron: return ' '.join(self.ipa(x) for x in self.pron[w].split() if x.lower() != w)
        if w.isdigit(): return ' '.join(self.ipa(x) for x in num(int(w)).split())
        if w in WEAK: return WEAK[w]
        if w in self.d: return self.d[w]
        if '-' in w: return ' '.join(self.ipa(x) for x in w.split('-') if x)
        for suf in ("'s", 's', 'ing', 'ed', 'er', 'ly'):
            b = w[:-len(suf)]
            if w.endswith(suf) and len(b) > 2:
                b = b if b in self.d else b + 'e' if suf in ('ing', 'ed', 'er') and b + 'e' in self.d else None
                if b:
                    p = self.d[b]
                    return p + {'ing': 'ɪŋ', 'er': 'əɹ', 'ly': 'li', 'ed': 'ᵻd' if p[-1] in 'td' else 't' if p[-1] in 'pkfsʃʧ' else 'd'}.get(
                        suf, 'ᵻz' if p[-1] in 'szʃʒʧʤ' else 's' if p[-1] in 'ptkfθ' else 'z')
        return guess(w)

    def say(self, text, role='narrator', speed=1.0):
        """-> (float32 mono, [[word, start, end], ...])"""
        pack, sp, pitch = ROLES.get(role, ROLES['narrator'])
        words = text.replace('—', ', ').replace('–', ', ').replace('…', '...').split()
        ids, own = [0], [-1]
        for i, w in enumerate(words):
            core = re.sub(r"[^\w'’-]", '', w)
            seq = self.ipa(core) if re.search(r'\w', core) else ''
            end = re.search(r'([.,!?;:]+)["”)]*$', w)
            if end: seq += '...' if end[1].startswith('..') else '!' if '!' in end[1] and '?' not in end[1] else end[1][-1]
            for c in seq + (' ' if i < len(words) - 1 else ''):
                if c in self.v: ids.append(self.v[c]); own.append(i)
        if not re.search(r'[.!?,]$', text): ids.append(self.v['.']); own.append(len(words) - 1)
        ids += [10, 0]; own += [-1, -1]
        style = self.p[pack][min(len(ids) - 1, 359)][None].astype(np.float32)
        wav, dur = self.s.run(None, {'input_ids': np.array([ids], np.int64), 'style': style,
                                     'speed': np.array([sp * speed / pitch], np.float32)})
        wav, dur = np.asarray(wav, np.float32).ravel(), np.asarray(dur).ravel()
        edge = np.concatenate([[0], np.cumsum(dur)]) * (len(wav) / max(1, dur.sum()))
        a = max(0, int(edge[1] - .03 * SR)); loud = np.nonzero(np.abs(wav) > .012)[0]
        b = min(len(wav), int(loud[-1] + .06 * SR)) if len(loud) else len(wav)
        times = []
        for i, w in enumerate(words):
            k = [j for j, o in enumerate(own) if o == i]
            if k: times.append([w, (edge[k[0]] - a) / SR / pitch, (edge[k[-1] + 1] - a) / SR / pitch])
        wav = wav[a:b]
        if pitch != 1: wav = np.interp(np.arange(0, len(wav) - 1, pitch), np.arange(len(wav)), wav).astype(np.float32)
        n = min(200, len(wav) // 4); wav[:n] *= np.linspace(0, 1, n); wav[-n:] *= np.linspace(1, 0, n)
        return wav * (.7 / max(.05, np.abs(wav).max())), times
