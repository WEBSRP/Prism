import base64
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'extension' / 'helpers'))
import score_logos

try:
    from PIL import Image
except ImportError:
    Image = None

URL = 'https://a.espncdn.com/i/teamlogos/soccer/500/123.png'


def png(size):
    buf = io.BytesIO()
    Image.new('RGB', size, 'orange').save(buf, 'PNG')
    return buf.getvalue()


class TestLogos(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, XDG_CACHE_HOME=temp))
        self.cache = Path(temp) / 'prism' / 'teams'
        self.fetch = self.enterContext(patch('urllib.request.build_opener')).return_value.open

    def test_only_public_team_images_from_the_correct_provider(self):
        for url in (None, '', 'file:///etc/passwd', URL + '?key=secret', URL.replace('https:', 'http:'),
                    URL.replace('com/', 'com.example/'), URL.replace('123', '../123'),
                    URL.replace('123.png', '123.svg'), URL.replace('a.', 'user@a.')):
            self.assertEqual(score_logos.badge('ESPN', url), '')
        self.assertEqual(score_logos.badge('Cricbuzz', URL), '')
        self.fetch.assert_not_called()

    @unittest.skipUnless(Image, 'Optional python3-pil not installed')
    def test_cache_padding_expiry_corruption_and_eviction(self):
        self.fetch.side_effect = lambda *args, **kwargs: io.BytesIO(png((240, 120)))
        encoded = score_logos.badge('ESPN', URL)
        with Image.open(io.BytesIO(base64.b64decode(encoded))) as image:
            self.assertEqual(image.size, (80, 80))
            self.assertEqual(image.getbbox(), (0, 20, 80, 60))
        self.assertEqual(score_logos.badge('ESPN', URL), encoded)
        self.fetch.assert_called_once()
        entry, = self.cache.glob('*.png')
        entry.write_bytes(b'damaged')
        self.assertEqual(score_logos.badge('ESPN', URL), encoded)
        os.utime(entry, (1, 1))
        self.assertEqual(score_logos.badge('ESPN', URL), encoded)
        self.assertEqual(self.fetch.call_count, 3)
        with patch.object(score_logos, 'MAX_ENTRIES', 1):
            score_logos.badge('ESPN', URL.replace('123', '412'))
        self.assertEqual(len(list(self.cache.glob('*.png'))), 1)

    @unittest.skipUnless(Image, 'Optional python3-pil not installed')
    def test_bad_images_never_cached(self):
        for blob in (b'<svg/>', png((2049, 1)), bytes(score_logos.MAX_BYTES + 1)):
            self.fetch.return_value = io.BytesIO(blob)
            with self.assertRaises((OSError, ValueError)):
                score_logos.badge('ESPN', URL)
        self.assertFalse(list(self.cache.glob('*.png')))
