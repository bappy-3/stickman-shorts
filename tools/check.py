#!/usr/bin/env python3
"""Checks syntax, JSON, and a preview of every example. Run from anywhere."""
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILLS = ['stickman-shorts']
failures = []


def find(pattern):
    return sorted(glob.glob(os.path.join(ROOT, pattern), recursive=True))


def name(path):
    return os.path.relpath(path, ROOT)


for path in find('**/*.py'):
    try:
        with open(path, encoding='utf-8') as f:
            compile(f.read(), path, 'exec')
    except SyntaxError as error:
        failures.append(f'{name(path)}: {error}')

for path in find('**/examples/*.json') + find('**/.claude-plugin/*.json') + find('.claude-plugin/*.json'):
    try:
        with open(path, encoding='utf-8') as f:
            json.load(f)
    except ValueError as error:
        failures.append(f'{name(path)}: {error}')

if shutil.which('node'):
    for skill in SKILLS:
        for path in find(f'{skill}/engine/*.js'):
            with open(path, 'rb') as f:
                result = subprocess.run(['node', '--check', '--input-type=module'], stdin=f, capture_output=True, text=True)
            if result.returncode:
                failures.append(f'{name(path)}: {result.stderr.strip()}')
else:
    print('Node not found: JavaScript syntax not checked')

with tempfile.TemporaryDirectory() as work:
    for skill in SKILLS:
        for example in find(f'{skill}/examples/*.json'):
            print(f'Previewing {name(example)} ...', flush=True)
            story = os.path.join(work, 'story.json')
            shutil.copy(example, story)
            result = subprocess.run(
                [sys.executable, os.path.join(ROOT, skill, 'scripts', 'make.py'), story, '--out', tempfile.mkdtemp(dir=work)],
                capture_output=True, text=True, timeout=600,
            )
            if result.returncode or 'Checks passed' not in result.stdout:
                failures.append(f'{name(example)} preview:\n{result.stdout}{result.stderr}')

if failures:
    sys.exit('\nFAILED\n' + '\n'.join(failures))
print('All checks passed.')
