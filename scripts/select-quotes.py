#!/usr/bin/env python3
"""Rebuild the small offline collection from a verified Quotable data download."""
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# curl -fLsS https://raw.githubusercontent.com/quotable-io/data/master/data/quotes.json -o dist/quotable.json
source = (ROOT / 'dist/quotable.json').read_bytes()
if hashlib.sha256(source).hexdigest() != 'ac39aa7dbbb6f0c8612bb00840d200dd0539e7c2f2207b3a61d322e6832c14c2':
    raise ValueError('Upstream data changed. Review it before regenerating the collection.')

# Alternate wordings, overlapping excerpts and unfinished entries in this snapshot.
omit = set("""
xjRJ2oXvhode c041Ur1c8R ovH4yrcP2KXM DHSz9oNRv15E UYpi0ue4EwbH mfGS-lWf2bFD
HqmUz-uqkFCn zJg0xZQ2Hk2f UZRrCYy2WC0n HHvawzJ0YMs3 SjSXV2RqMnq3 8SnLHyn1oiCH
3BOQbdqBbzOd Mv26be7c-4_i dO8CMrZCBgBw DqmA8fnr4xJY 94-9NFLcRNOc i8lV7rU4HN40
r0Ioz99q4PGu M_3sjCS_e7k2 fZA1DYvIimJ_ h3vqfIeuhcho
""".split())
rows = {}
for row in sorted(json.loads(source), key=lambda r: len(r['content'])):
    if 'Famous Quotes' not in row['tags'] or row['_id'] in omit:
        continue
    text = ' '.join(row['content'].split())
    author = row['author'].strip()
    key = re.sub(r'\W+', '', text.casefold())
    if key and author and len(text) <= 145:
        rows.setdefault(key, [text, author])
    if len(rows) == 1000:
        break
if len(rows) != 1000:
    raise ValueError('Expected 1,000 distinct entries')
output = ',\n'.join(json.dumps(pair, ensure_ascii=False) for pair in rows.values())
(ROOT / 'extension/assets/quotes.local.json').write_text('[\n' + output + '\n]\n', encoding='utf-8')
print(len(rows), 'quotes from', len({author for _, author in rows.values()}), 'attributions')
