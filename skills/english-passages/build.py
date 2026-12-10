"""Build deterministic static passage shards from the pinned NQ train gzip."""
import argparse
from array import array
from collections import Counter, defaultdict
from dataclasses import dataclass
import gzip
import hashlib
import html
import importlib.util
import json
from pathlib import Path
import re
import sys
import unicodedata
from urllib.parse import parse_qs, urlencode, urlsplit

sys.dont_write_bytecode = True
ENGINE_BUILD = Path(__file__).resolve().parents[1] / 'passage-search' / 'build.py'
engine_spec = importlib.util.spec_from_file_location('simple_wiki_build', ENGINE_BUILD)
engine = importlib.util.module_from_spec(engine_spec)
engine_spec.loader.exec_module(engine)
bucket, pack_postings, tokens = engine.bucket, engine.pack_postings, engine.tokens

REVISION = '749c02daef3e3124c440559868183e6495e41ff5'
SOURCE = f'https://huggingface.co/datasets/artefactory/natural-questions/resolve/{REVISION}/data/simplified-nq-train.jsonl.gz'
SHA256 = '1c76a71a9d5d31f2d15881b202b03241fa56140ffe05d42de5f3124413f92243'
LICENSE = 'https://creativecommons.org/licenses/by-sa/3.0/'
PREFIX = 'https://en.wikipedia.org/w/index.php?'
POSTINGS_SHARDS, RECORDS_PER_SHARD = 512, 128
MAX_TEXT, MAX_ROWS, MAX_HOLDOUT = 1150, 48000, 96
TAG = re.compile(r'^</?[A-Za-z][A-Za-z0-9:-]*>$')
HEAD = re.compile(r'<(H[2-6])> (.{1,180}?) </\1>', re.I)
WORD = re.compile(r'[^\W_]+', re.UNICODE)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def key(text):
    return ' '.join(WORD.findall(unicodedata.normalize('NFKC', text).casefold()))


def plain(words):
    return ' '.join(html.unescape(word) for word in words if not TAG.fullmatch(word)).strip()


def original_url(value):
    url = urlsplit(html.unescape(value))
    param = parse_qs(url.query)
    if url.scheme != 'https' or url.netloc != 'en.wikipedia.org' or url.path.lstrip('/') != 'w/index.php':
        return None
    if not param.get('title') or not param.get('oldid') or not param['oldid'][0].isdigit():
        return None
    title = param['title'][0]
    article = unicodedata.normalize('NFC', re.sub(r'[ _]+', ' ', title)).strip().casefold()
    return article, title.replace('_', ' '), PREFIX + urlencode({'title': title, 'oldid': param['oldid'][0]}), \
        PREFIX + urlencode({'title': title, 'action': 'history'})


def bounded(words, start, end):
    visible, size = [], 0
    for index in range(start, end):
        word = plain([words[index]])
        if not word:
            continue
        if size + len(word) + bool(visible) > MAX_TEXT:
            return ' '.join(visible), index
        visible.append(word)
        size += len(word) + (len(visible) > 1)
    return ' '.join(visible), end


@dataclass(slots=True)
class Passage:
    article: str
    question_key: str
    full_key: str
    visible_key: str
    record: list
    holdout: dict | None
    selection: str


def passage(row):
    identity = original_url(row['document_url'])
    if not identity:
        return None
    article, title, url, history = identity
    annotation, = row['annotations']
    span = annotation['long_answer']
    start, end = span['start_token'], span['end_token']
    if not 0 <= start < end or end - start > 2000:
        return None
    document = row['document_text']
    words = document.split(' ', end + 1)
    if len(words) < end or words[start].lower() != '<p>' or words[end - 1].lower() != '</p>':
        return None
    text, offset = bounded(words, start, end)
    visible = key(text)
    if len(visible) < 80:
        return None
    question = row['question_text']
    question_key = key(question)
    if not question_key:
        return None
    full = key(plain(words[start:end]))
    example_id = str(row['example_id'])
    heading = None
    if start:
        prefix = ' '.join(words[:start])
        for head in HEAD.finditer(prefix):
            heading = plain(head[2].split())
    span_digest = digest(text)
    coordinates = dict(contributorsUrl=history, exampleId=example_id, startToken=start, endToken=offset,
                       annotatedEndToken=end, digest=span_digest)
    if heading:
        coordinates['section'] = heading
    record_id = 'nq-train:' + digest(f'{url}\n{start}\n{offset}\n{span_digest}')
    output = [record_id, title, url, text, coordinates]
    holdout = None
    short = annotation['short_answers']
    if len(short) == 1 and annotation['yes_no_answer'] == 'NONE':
        left, right = short[0]['start_token'], short[0]['end_token']
        if start <= left < right <= end:
            answer = plain(words[left:right])
            if 1 <= len(key(answer)) <= 160:
                holdout = dict(id=example_id, question=question, answer=answer, sourceUrl=url)
    return Passage(article, question_key, full, visible, output, holdout, digest('english-passages/pack/v1/' + example_id))


def selection(items):
    split = lambda article: int(digest('english-passages/article/v1/' + article)[:2], 16) % 13 == 0
    candidates = [item for item in items if item.holdout and split(item.article)]
    candidates.sort(key=lambda item: (digest('english-passages/holdout/v1/' + item.question_key), item.selection))
    questions, articles, excerpts, full = set(), set(), set(), set()
    held = []
    for item in candidates:
        if item.question_key in questions or item.article in articles or item.visible_key in excerpts or item.full_key in full:
            continue
        questions.add(item.question_key)
        articles.add(item.article)
        excerpts.add(item.visible_key)
        full.add(item.full_key)
        held.append(item.holdout)
        if len(held) == MAX_HOLDOUT:
            break
    if len(held) != MAX_HOLDOUT:
        raise ValueError('Insufficient evaluation rows')
    pack = []
    for item in sorted(items, key=lambda item: item.selection):
        if split(item.article) or item.question_key in questions or item.article in articles or \
                item.visible_key in excerpts or item.visible_key in full or item.full_key in full or item.full_key in excerpts:
            continue
        questions.add(item.question_key)
        articles.add(item.article)
        excerpts.add(item.visible_key)
        full.add(item.full_key)
        pack.append(item.record)
        if len(pack) == MAX_ROWS:
            break
    return pack, held


def encoded(value):
    data = json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()
    return gzip.compress(data, compresslevel=6, mtime=0)


def build(source, output, holdout):
    with source.open('rb') as stream:
        actual = hashlib.file_digest(stream, 'sha256').hexdigest()
    if actual != SHA256:
        raise ValueError('Unexpected training gzip SHA-256: ' + actual)
    data = []
    with gzip.open(source, 'rb') as stream:
        for i, line in enumerate(stream, 1):
            item = passage(json.loads(line))
            if item:
                data.append(item)
            if i % 50000 == 0:
                print(f'Scanned {i} training rows', flush=True)
    if i != 307373:
        raise ValueError('Unexpected training row count')
    records, held = selection(data)
    del data
    output.mkdir(parents=True, exist_ok=False)
    lengths = {}
    checksums = {}
    postings = defaultdict(lambda: array('I'))

    def save(name, value):
        payload = encoded(value)
        if len(payload) > 512_000:
            raise ValueError('Shard exceeds 512 KB: ' + name)
        (output / name).write_bytes(payload)
        lengths[name] = len(payload)
        checksums[name] = hashlib.sha256(payload).hexdigest()

    for row, (_, title, _, text, _) in enumerate(records):
        title_terms = set(tokens(title))
        frequency = Counter(tokens(text))
        for term in frequency.keys() | title_terms:
            weight = min(frequency[term], 7) + (8 if term in title_terms else 0)
            postings[term].append(row * 16 + weight)
    for start in range(0, len(records), RECORDS_PER_SHARD):
        save(f'r{start // RECORDS_PER_SHARD:04d}.json.gz', records[start:start + RECORDS_PER_SHARD])
    groups = [{} for _ in range(POSTINGS_SHARDS)]
    for term, rows in sorted(postings.items()):
        if len(rows) <= len(records) * 0.25:
            groups[bucket(term)][term] = pack_postings(rows)
    for number, group in enumerate(groups):
        save(f'p{number:03d}.json.gz', group)
    manifest = dict(format=1, articles=len(records), inputRows=i, postingsShards=POSTINGS_SHARDS,
                    recordsPerShard=RECORDS_PER_SHARD, source='English Wikipedia contributors via Natural Questions v1.0 TRAIN',
                    snapshot='Natural Questions v1.0 simplified TRAIN', sourceRevision=REVISION, sourceUrl=SOURCE,
                    sourceSha256=SHA256, license='CC BY-SA 3.0', licenseUrl=LICENSE,
                    adaptation='Prose from annotated long-answer spans; markup removed, normalized and length limited.',
                    compressedBytes=sum(lengths.values()), shards=lengths, shardSha256=checksums)
    if manifest['compressedBytes'] >= 100_000_000:
        raise ValueError('Passage corpus exceeds the preregistered artifact size budget')
    (output / 'manifest.json.gz').write_bytes(encoded(manifest))
    notice = Path(__file__).with_name('ATTRIBUTION.txt').read_bytes()
    (output / 'ATTRIBUTION.txt').write_bytes(notice)
    holdout.parent.mkdir(parents=True, exist_ok=True)
    holdout.write_bytes(encoded(held))
    print(f"{len(records):,} passages, {len(lengths)} shards, {manifest['compressedBytes']:,} compressed bytes", flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--holdout', type=Path, required=True)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    build(args.source, args.destination, args.holdout)
