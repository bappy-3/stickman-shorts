#!/usr/bin/env python3
"""Rebuilds the upload zip from the skill folder."""
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKILL = 'stickman-shorts'

source = os.path.join(ROOT, SKILL)
target = os.path.join(ROOT, SKILL + '.zip')
with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
    for here, folders, files in os.walk(source):
        folders[:] = sorted(f for f in folders if f != '__pycache__' and not f.endswith('_video'))
        for file in sorted(files):
            if file != '.DS_Store' and not file.endswith('.pyc'):
                path = os.path.join(here, file)
                archive.write(path, os.path.join(SKILL, os.path.relpath(path, source)))
print(f'{SKILL}.zip: {os.path.getsize(target) / 1e3:.0f} KB')
