"""Build the deterministic Simple English Wikipedia lead index."""
import argparse
from array import array
from base64 import b64encode
from collections import Counter, defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import re
import unicodedata
from urllib.request import urlretrieve

REVISION = '3e1f92c331f318af862b87e2319ed5dc26d80f5d'
SNAPSHOT = '20231101.simple'
SOURCE_URL = f'https://huggingface.co/datasets/wikimedia/wikipedia/resolve/{REVISION}/{SNAPSHOT}/train-00000-of-00001.parquet'
SOURCE_SHA256 = '31bded16768a47c286becd292079122f5d7d4397a17b87d4250a00ccd581e6f0'
POSTINGS_SHARDS = 512
RECORDS_PER_SHARD = 256
LEAD_LIMIT = 1250
STOPS = frozenset('a an and are at be been being but by did do does for from had has have how i in is it its of on or s she that the their them they this to was were what when where which who why will with would you your'.split())
WORD = re.compile(r'[^\W_]{2,40}', re.UNICODE)


def tokens(text):
    normalized = unicodedata.normalize('NFKD', text.lower())
    plain = ''.join(ch for ch in normalized if not unicodedata.category(ch).startswith('M'))
    return [word for word in WORD.findall(plain) if word not in STOPS]


def bucket(term):
    value = 2166136261
    for ch in term.encode('utf-8'):
        value = ((value ^ ch) * 16777619) & 0xffffffff
    return value % POSTINGS_SHARDS


def lead(text):
    paragraphs = [re.sub(r'\s+', ' ', item.strip()) for item in re.split(r'\n\s*\n', text)]
    selected = ' '.join(item for item in paragraphs if len(item) >= 18) or ' '.join(filter(None, paragraphs))
    if len(selected) <= LEAD_LIMIT:
        return selected
    last = max(selected.rfind(mark, 0, LEAD_LIMIT) for mark in ('. ', '? ', '! '))
    boundary = last + 1 if last >= LEAD_LIMIT * 0.6 else selected.rfind(' ', 0, LEAD_LIMIT)
    return selected[:boundary if boundary > 0 else LEAD_LIMIT]


def pack_postings(docs):
    previous = 0
    encoded = bytearray()
    for row in docs:
        delta = row - previous
        previous = row
        while delta >= 128:
            encoded.append((delta & 127) | 128)
            delta >>= 7
        encoded.append(delta)
    return [len(docs), b64encode(encoded).decode('ascii')]


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8')


def build(source, destination):
    from pyarrow.parquet import ParquetFile
    with source.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    if digest != SOURCE_SHA256:
        raise ValueError(f'Unexpected input checksum: {digest}')
    destination.mkdir()
    lengths = {}
    postings = defaultdict(lambda: array('I'))
    pending = []
    articles = 0

    def save(name, value):
        payload = gzip.compress(json_bytes(value), compresslevel=6, mtime=0)
        if len(payload) > 50_000_000:
            raise ValueError(f'Shard exceeds deployment limit: {name}')
        (destination / name).write_bytes(payload)
        lengths[name] = len(payload)

    table = ParquetFile(source)
    for batch in table.iter_batches(batch_size=2048):
        for row in batch.to_pylist():
            text = lead(row['text'] or '')
            if not text:
                continue
            title = row['title']
            url = row['url']
            article_id = row['id']
            if not article_id.isdigit() or not url.startswith('https://simple.wikipedia.org/wiki/'):
                raise ValueError(f'Invalid source article: {article_id}')
            title_terms = set(tokens(title))
            frequency = Counter(tokens(text))
            for term in frequency.keys() | title_terms:
                weight = min(frequency[term], 7) + (8 if term in title_terms else 0)
                postings[term].append(articles * 16 + weight)
            pending.append([article_id, title, url, text])
            articles += 1
            if len(pending) == RECORDS_PER_SHARD:
                save(f'r{(articles - 1) // RECORDS_PER_SHARD:04d}.json.gz', pending)
                pending = []
    if pending:
        save(f'r{(articles - 1) // RECORDS_PER_SHARD:04d}.json.gz', pending)
    groups = [{} for _ in range(POSTINGS_SHARDS)]
    for term, docs in sorted(postings.items()):
        if len(docs) <= articles * 0.25:
            groups[bucket(term)][term] = pack_postings(docs)
    for index, group in enumerate(groups):
        save(f'p{index:03d}.json.gz', group)

    manifest = dict(
        format=1, articles=articles, inputRows=table.metadata.num_rows,
        postingsShards=POSTINGS_SHARDS, recordsPerShard=RECORDS_PER_SHARD,
        source='Simple English Wikipedia contributors', snapshot=SNAPSHOT,
        sourceRevision=REVISION, sourceUrl=SOURCE_URL, sourceSha256=SOURCE_SHA256,
        license='CC BY-SA 3.0', licenseUrl='https://creativecommons.org/licenses/by-sa/3.0/',
        adaptation='Plain-text article leads, whitespace normalized and length limited.',
        compressedBytes=sum(lengths.values()), shards=lengths,
    )
    (destination / 'manifest.json.gz').write_bytes(gzip.compress(json_bytes(manifest), compresslevel=6, mtime=0))
    (destination / 'ATTRIBUTION.txt').write_text('Simple English Wikipedia contributors.\nAdaptation: article lead excerpts, truncated and whitespace-normalized.\nEach returned excerpt includes its source article and contributor history URLs.\nSource: https://huggingface.co/datasets/wikimedia/wikipedia/tree/3e1f92c331f318af862b87e2319ed5dc26d80f5d/20231101.simple\nSnapshot: 20231101.simple\nLicense: Creative Commons Attribution-ShareAlike 3.0 International\nhttps://creativecommons.org/licenses/by-sa/3.0/\nWikimedia reuse terms:\nhttps://foundation.wikimedia.org/wiki/Policy:Terms_of_Use#7._Licensing_of_Content\n', encoding='utf-8')
    print(f'{articles:,} leads, {len(lengths)} shards, {manifest["compressedBytes"] / 1e6:.2f} MB compressed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('destination', type=Path)
    parser.add_argument('--source', type=Path, required=True)
    args = parser.parse_args()
    if not args.source.exists():
        urlretrieve(SOURCE_URL, args.source)
    build(args.source, args.destination)
