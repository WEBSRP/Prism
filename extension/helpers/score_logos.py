"""Build small team badges off the Shell thread, separate from score requests."""
import base64
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import signal
import sys
import tempfile
import time
import urllib.request

sys.dont_write_bytecode = True
from scores import logo_url, NoRedirect

MAX_BYTES = 512 * 1024
MAX_ENTRIES = 64
LIFETIME = 7 * 86400


def thumbnail(url):
    from PIL import Image

    request = urllib.request.Request(url, headers={'User-Agent': 'Prism/0.1 (GNOME match score widget)'})
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=4) as response:
        blob = response.read(MAX_BYTES + 1)
    if len(blob) > MAX_BYTES:
        raise ValueError('Oversize badge')
    with Image.open(io.BytesIO(blob), formats=['PNG', 'JPEG', 'WEBP']) as source:
        if max(source.size) > 2048 or getattr(source, 'is_animated', False):
            raise ValueError('Invalid badge dimensions or animation')
        image = source.convert('RGBA')
        image.thumbnail((80, 80), Image.Resampling.LANCZOS)
        canvas = Image.new('RGBA', (80, 80))
        canvas.paste(image, ((80 - image.width) // 2, (80 - image.height) // 2))
        buffer = io.BytesIO()
        canvas.save(buffer, format='PNG')
        return buffer.getvalue()


def cached(dest):
    from PIL import Image

    try:
        if time.time() - dest.stat().st_mtime >= LIFETIME:
            return None
        with dest.open('rb') as source:
            data = source.read(32769)
        if len(data) <= 32768:
            with Image.open(io.BytesIO(data), formats=['PNG']) as image:
                if image.size == (80, 80) and image.mode == 'RGBA' and not image.is_animated:
                    image.verify()
                    return data
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        pass
    return None


def badge(provider, url):
    if not logo_url(provider, url):
        return ''
    root = Path(os.environ.get('XDG_CACHE_HOME') or Path.home()/'.cache') / 'prism' / 'teams'
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    dest = root / (hashlib.sha256(url.encode()).hexdigest() + '.png')
    with (root / '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        data = cached(dest)
        if not data:
            data = thumbnail(url)
            with tempfile.NamedTemporaryFile(dir=root, delete=False) as tmp:
                tmp.write(data)
            os.replace(tmp.name, dest)
            entries = sorted(root.glob('*.png'), key=lambda p: p.stat().st_mtime, reverse=True)
            for old in entries[MAX_ENTRIES:]:
                old.unlink(missing_ok=True)
        return base64.b64encode(data).decode('ascii')


if __name__ == '__main__':
    signal.alarm(12)
    results = []
    for url in sys.argv[2:4]:
        try:
            results.append(badge(sys.argv[1], url))
        except Exception:
            results.append('')
    print(json.dumps(results))
