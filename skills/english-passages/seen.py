"""Derive a separate training-only holdout on indexed article revisions."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
from build import SHA256, digest, encoded, key, original_url, passage


def shingles(value):
    words = value.split()
    return set(zip(words, words[1:], words[2:], words[3:], words[4:]))


def load_records(pack):
    records = {}
    for shard in sorted(pack.glob('r*.json.gz')):
        for record in json.loads(gzip.decompress(shard.read_bytes())):
            if record[2] in records:
                raise ValueError('Duplicate indexed article revision')
            records[record[2]] = record
    if not records:
        raise ValueError('Expected a frozen indexed corpus')
    return records


def panel(source, pack, destination):
    with source.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != SHA256:
            raise ValueError('Unexpected training gzip')
    records = load_records(pack)
    indexed_ids = {record[4]['exampleId'] for record in records.values()}
    indexed_questions = set()
    indexed_full = set()
    indexed_text = {key(record[3]) for record in records.values()}
    candidates = []
    with gzip.open(source, 'rb') as stream:
        for line in stream:
            row = json.loads(line)
            identity = original_url(row['document_url'])
            if not identity or identity[2] not in records:
                continue
            record = records[identity[2]]
            item = passage(row)
            if not item:
                continue
            if str(row['example_id']) in indexed_ids:
                indexed_questions.add(item.question_key)
                indexed_full.add(item.full_key)
                continue
            if not item.holdout:
                continue
            original, alternative = record[4], item.record[4]
            if original['startToken'] < alternative['annotatedEndToken'] and alternative['startToken'] < original['annotatedEndToken']:
                continue
            indexed, held = shingles(key(record[3])), shingles(item.full_key)
            if len(indexed & held) / max(1, min(len(indexed), len(held))) >= 0.4:
                continue
            candidates.append(item)
    selected, seen_articles, seen_questions, seen_text = [], set(), set(), set()
    for item in sorted(candidates, key=lambda item: (digest('english-passages/seen/v1/' + item.question_key), item.selection)):
        if (item.article in seen_articles or item.question_key in seen_questions or item.question_key in indexed_questions or
                item.visible_key in indexed_text or item.full_key in indexed_text or item.full_key in indexed_full or
                item.visible_key in indexed_full or item.visible_key in seen_text or item.full_key in seen_text):
            continue
        selected.append(item.holdout)
        seen_articles.add(item.article)
        seen_questions.add(item.question_key)
        seen_text.update([item.visible_key, item.full_key])
        if len(selected) >= 48:
            break
    if not selected:
        raise ValueError('No same-revision questions met the published selection rules')
    destination.write_bytes(encoded(selected))
    print(f'Selected {len(selected)} nonoverlapping same-revision questions')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('pack', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    panel(args.source, args.pack, args.destination)
