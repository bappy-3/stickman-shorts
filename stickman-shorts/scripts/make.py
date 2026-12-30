#!/usr/bin/env python3
"""story.json -> animated stickman video (MP4).

  make.py story.json            check the story and write sheet.jpg (one frame per camera segment)
  make.py story.json --render   write video.mp4, cover.jpg and post.txt (safe to re-run: it resumes)
"""
import argparse
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from narrate import narrate

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.realpath(os.path.join(HERE, '..', 'engine'))
CACHE = os.path.join(os.path.expanduser('~'), '.cache', 'stickman-shorts')
TYPES = {'wav': 'audio/wav', 'html': 'text/html', 'js': 'text/javascript', 'woff2': 'font/woff2'}


def bootstrap():
    """The narrator needs numpy and onnxruntime: use them if present, else a private venv."""
    try:
        import numpy  # noqa: F401
        import onnxruntime  # noqa: F401
        return True
    except ImportError:
        pass
    if os.environ.get('SS_BOOT'):
        sys.exit('Voice setup failed: numpy or onnxruntime is missing.')
    venv = os.path.join(CACHE, 'venv')
    python = os.path.join(venv, 'Scripts' if os.name == 'nt' else 'bin', 'python')
    if not os.path.exists(python):
        subprocess.run([sys.executable, '-m', 'venv', venv], check=True)
    if subprocess.run([python, '-c', 'import numpy, onnxruntime'], capture_output=True).returncode:
        print('Setting up the narrator (first run only) ...', flush=True)
        install = subprocess.run([python, '-m', 'pip', 'install', '-q', '--disable-pip-version-check',
                                  'numpy', 'onnxruntime', 'imageio-ffmpeg'], capture_output=True, text=True)
        if install.returncode:
            print('WARNING: could not install the narrator (no PyPI access). Continuing with captions only.', flush=True)
            return False
    sys.exit(subprocess.run([python, *sys.argv], env={**os.environ, 'SS_BOOT': '1'}).returncode)


def ffmpeg():
    """A system ffmpeg if there is one, else the imageio-ffmpeg wheel in a private venv."""
    found = shutil.which('ffmpeg')
    if found:
        return found
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        pass
    venv = os.path.join(CACHE, 'venv')
    python = os.path.join(venv, 'Scripts' if os.name == 'nt' else 'bin', 'python')
    ask = [python, '-c', 'import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())']
    if not os.path.exists(python):
        print('Setting up ffmpeg (first run only) ...', flush=True)
        subprocess.run([sys.executable, '-m', 'venv', venv], check=True)
    result = subprocess.run(ask, capture_output=True, text=True)
    if result.returncode:
        install = subprocess.run([python, '-m', 'pip', 'install', '-q', '--disable-pip-version-check', 'imageio-ffmpeg'],
                                 capture_output=True, text=True)
        if install.returncode:
            sys.exit('Need ffmpeg. Install it, or allow package installs from PyPI.\n' + install.stderr[-500:])
        result = subprocess.run(ask, capture_output=True, text=True, check=True)
    return result.stdout.strip()


def browser():
    home = os.path.expanduser('~')
    patterns = [os.environ.get('CHROME_PATH', ''),
                '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
                '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
                '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
                'C:/Program Files*/Google/Chrome/Application/chrome.exe',
                'C:/Program Files*/Microsoft/Edge/Application/msedge.exe']
    for root in (os.environ.get('PLAYWRIGHT_BROWSERS_PATH', ''), '/opt/pw-browsers', home + '/.cache/ms-playwright',
                 home + '/Library/Caches/ms-playwright', home + '/AppData/Local/ms-playwright'):
        if root:
            patterns += [root + p for p in ('/chromium-*/chrome-linux*/chrome', '/chromium-*/chrome-win*/chrome.exe',
                                            '/chromium-*/chrome-mac*/*.app/Contents/MacOS/*',
                                            '/chromium_headless_shell-*/*/*headless*shell*')]
    for pattern in patterns:
        for path in sorted(glob.glob(pattern), reverse=True) if pattern else []:
            if os.path.isfile(path) and os.access(path, os.X_OK):
                return path
    for name in ('google-chrome', 'chromium', 'chromium-browser', 'chrome', 'microsoft-edge'):
        if shutil.which(name):
            return shutil.which(name)
    sys.exit('Need Google Chrome, Edge, Brave or Chromium. Install one, or set CHROME_PATH.')


class Server:
    """Serves the engine to the headless browser and receives frames, audio and messages. Local only."""

    def __init__(self, film, work, out):
        self.film, self.work, self.out = film, work, out
        self.done, self.warnings, self.fail, self.frames, self.todo = set(), [], None, 0, {}
        server = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def log_message(self, *args):
                pass

            def send(self, body=b'', kind='text/plain', code=200):
                self.send_response(code)
                self.send_header('Content-Type', kind)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                path, _, query = self.path.partition('?')
                if path == '/film.json':
                    return self.send(json.dumps(server.film).encode(), 'application/json')
                if path == '/todo':
                    return self.send(json.dumps(server.todo.get(query, [])).encode(), 'application/json')
                root = os.path.realpath(server.work) if path.startswith('/v/') else ENGINE
                file = os.path.realpath(os.path.join(root, path.lstrip('/')))
                if not file.startswith(root + os.sep) or not os.path.isfile(file):
                    return self.send(code=404)
                with open(file, 'rb') as f:
                    self.send(f.read(), TYPES.get(file.rsplit('.', 1)[-1], 'application/octet-stream'))

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
                path, _, query = self.path.partition('?')
                number = ''.join(c for c in query if c.isdigit() or c == '.')
                target = None
                if path == '/warn':
                    server.warnings.append(body.decode())
                elif path == '/fail':
                    server.fail = body.decode()
                elif path == '/done':
                    server.done.add(query or 'audio')
                elif path == '/frame':
                    target = os.path.join(server.work, 'f', '%06d.jpg' % int(number))
                elif path == '/audio':
                    target = os.path.join(server.work, 'mix.wav')
                elif path == '/sheet':
                    target = os.path.join(server.out, 'sheet.jpg')
                elif path == '/still':
                    target = os.path.join(server.out, 'still_%s.jpg' % number)
                if target:
                    with open(target + '.part', 'wb') as f:
                        f.write(body)
                    os.replace(target + '.part', target)
                    server.frames += path == '/frame'
                self.send()

        self.http = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.http.daemon_threads = True
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def open(self, exe, query, tag):
        args = [exe, '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
                '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
                '--disable-dev-shm-usage', '--hide-scrollbars', '--user-data-dir=' + os.path.join(self.work, 'chrome-' + tag)]
        if 'headless' in os.path.basename(exe).lower():
            args.remove('--headless=new')
        if hasattr(os, 'geteuid') and os.geteuid() == 0:
            args.append('--no-sandbox')
        url = 'http://127.0.0.1:%d/index.html?%s' % (self.http.server_address[1], query)
        return subprocess.Popen(args + [url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def wait(self, tags, procs, limit=1e9, tick=None):
        start = last = time.time()
        count = -1
        while not tags <= self.done:
            time.sleep(.1)
            if self.fail:
                stop(procs)
                sys.exit('Engine error: ' + self.fail)
            if self.frames != count:
                count, last = self.frames, time.time()
            if tick:
                tick()
            if time.time() - start > limit or time.time() - last > 240:
                return False
            if all(p.poll() is not None for p in procs):
                time.sleep(.5)
                return tags <= self.done
        return True


def stop(procs):
    for p in procs:
        if p.poll() is None:
            p.terminate()
    for p in procs:
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            p.kill()


def check(story):
    """Story-level checks. The engine adds its own for unknown words and timing."""
    notes = []
    shots = story['shots']
    total = sum(max(.8, float(s.get('t') or 3)) for s in shots)
    if not shots[0].get('card'):
        notes.append('shot 1 has no "card": the hook needs a title that reads with the sound off')
    want = float(story.get('length') or 0)
    if want and abs(total - want) > max(2, want * .05):
        notes.append('shots add up to %.0fs but "length" is %.0fs: change shot "t" values or add shots' % (total, want))
    start = 0.0
    for i, shot in enumerate(shots, 1):
        length = max(.8, float(shot.get('t') or 3))
        cues = sum(str(v).count('@') for v in shot.get('who', {}).values()) + str(shot.get('cam', '')).count('@')
        if length > 6 and cues < 2:
            notes.append('shot %d (%.1fs-%.1fs) holds for %.0fs with little change: add "@" cues or split it' % (i, start, start + length, length))
        start += length
    if not any(s.get('end') for s in shots):
        notes.append('no "end" card: close on a short line such as "GET UP."')
    return total, notes


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('story')
    parser.add_argument('--render', action='store_true')
    parser.add_argument('--out', help='output folder (default: <story>_video)')
    parser.add_argument('--stills', help='comma separated seconds: save full-size frames')
    parser.add_argument('--fps', type=int, default=30)
    parser.add_argument('--workers', type=int)
    parser.add_argument('--budget', type=float, default=1e9, help='stop after this many seconds; run again to resume')
    opt = parser.parse_args()
    started = time.time()
    try:
        with open(opt.story, encoding='utf-8') as f:
            story = json.load(f)
    except ValueError as error:
        sys.exit('%s is not valid JSON: %s' % (opt.story, error))
    if not story.get('shots'):
        sys.exit('The story needs "shots".')
    shape = str(story.get('format', 'shorts')).lower()
    if shape not in ('shorts', 'normal'):
        sys.exit('"format" must be "shorts" (9:16) or "normal" (16:9)')
    W, H = (1080, 1920) if shape == 'shorts' else (1920, 1080)
    out = os.path.abspath(opt.out or os.path.splitext(opt.story)[0] + '_video')
    work = os.path.join(out, '.work')
    frames = os.path.join(work, 'f')
    os.makedirs(frames, exist_ok=True)
    spoken = []
    if any(s.get('say') for s in story['shots']):
        if str(story.get('voice', 'narrator')).lower() != 'none' and not bootstrap():
            story['voice'] = 'none'
        narrate(story, work, spoken)
    total, notes = check(story)
    notes += spoken
    film = {'story': story, 'W': W, 'H': H, 'fps': opt.fps}
    exe = browser()

    if not opt.render:
        if not opt.stills:
            film.update(W=W * 2 // 5, H=H * 2 // 5)
        server = Server(film, work, out)
        mode = 'stills' if opt.stills else 'sheet'
        query = 'mode=stills&t=' + opt.stills if opt.stills else 'mode=sheet'
        procs = [server.open(exe, query, 'p')]
        ok = server.wait({mode}, procs, 400)
        stop(procs)
        if not ok:
            sys.exit('The preview did not finish. Check that the browser can run headless.')
        notes += server.warnings
        print('%s: %.1fs, %s, %d shots' % (story.get('title', 'untitled'), total, shape, len(story['shots'])))
        for note in dict.fromkeys(notes):
            print('FIX:', note)
        print('%s%s: %s  (%.0fs)' % ('' if notes else 'Checks passed. ', 'Stills' if opt.stills else 'Sheet', out, time.time() - started))
        return

    count = int(round(total * opt.fps))
    source = json.dumps(film, sort_keys=True).encode()
    for path in sorted(glob.glob(os.path.join(ENGINE, '*.js'))):
        with open(path, 'rb') as f:
            source += f.read()
    signature = hashlib.sha256(source).hexdigest()
    sig_file, mix = os.path.join(work, 'sig'), os.path.join(work, 'mix.wav')
    previous = ''
    if os.path.exists(sig_file):
        with open(sig_file) as f:
            previous = f.read()
    if previous != signature:  # story or engine changed: start the frames again
        shutil.rmtree(frames)
        os.makedirs(frames)
        with open(sig_file, 'w') as f:
            f.write(signature)
        if os.path.exists(mix):
            os.remove(mix)

    encoder = ffmpeg()
    todo = [i for i in range(count) if not os.path.exists(os.path.join(frames, '%06d.jpg' % i))]
    workers = opt.workers or max(1, min(4, (os.cpu_count() or 2) // 2))
    server = Server(film, work, out)
    procs, tags = [], set()
    if todo:
        print('Rendering %dx%d at %d fps: %d of %d frames, %d workers' % (W, H, opt.fps, len(todo), count, workers), flush=True)
        blocks = [todo[i:i + 12] for i in range(0, len(todo), 12)]
        for w in range(workers):
            mine = [f for block in blocks[w::workers] for f in block]
            if mine:
                server.todo[str(w)] = mine
                tags.add(str(w))
                procs.append(server.open(exe, 'mode=render&w=%d' % w, 'w%d' % w))
    if not os.path.exists(mix):
        procs.append(server.open(exe, 'mode=audio', 'a'))
        tags.add('audio')
    mark, first = [time.time()], []

    def tick():
        if server.frames and not first:
            first.append(time.time())
        if first and time.time() - mark[0] > 15:
            mark[0] = time.time()
            rate = server.frames / (time.time() - first[0] + .1)
            left = (len(todo) - server.frames) / max(rate, .01)
            print('  %d/%d frames, about %.0fs left' % (count - len(todo) + server.frames, count, left), flush=True)

    ok = server.wait(tags, procs, max(20, opt.budget - (time.time() - started)), tick) if tags else True
    stop(procs)
    if not ok:
        print('PAUSED at %d/%d frames. Run the same command again to continue.' % (len(glob.glob(frames + '/*.jpg')), count))
        sys.exit(3)

    video = os.path.join(out, 'video.mp4')
    result = subprocess.run([
        encoder, '-y', '-v', 'error', '-framerate', str(opt.fps), '-i', os.path.join(frames, '%06d.jpg'), '-i', mix,
        '-vf', 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
        '-af', 'loudnorm=I=-14:TP=-1.2:LRA=11', '-ar', '48000', '-c:v', 'libx264', '-preset', 'medium', '-crf', '23',
        '-c:a', 'aac', '-b:a', '192k', '-t', '%.3f' % total, '-movflags', '+faststart', video,
    ], capture_output=True, text=True)
    if result.returncode:
        sys.exit('ffmpeg failed: ' + result.stderr[-800:])
    cover = min(count - 1, int(float(story.get('cover', 1.2)) * opt.fps))
    shutil.copy(os.path.join(frames, '%06d.jpg' % cover), os.path.join(out, 'cover.jpg'))
    if story.get('post'):
        with open(os.path.join(out, 'post.txt'), 'w', encoding='utf-8') as f:
            f.write(story['post'])
    shutil.rmtree(work, ignore_errors=True)
    print('DONE %s  %.1fs %dx%d, %.1f MB, took %.0fs' % (video, total, W, H, os.path.getsize(video) / 1e6, time.time() - started))


if __name__ == '__main__':
    main()
