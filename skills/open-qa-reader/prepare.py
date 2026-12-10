"""Select article-disjoint positive and null records from official NQ train."""
import argparse
import gzip
import hashlib
from html import unescape
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import parse_qs, urlsplit

SOURCE_SHA256 = '1c76a71a9d5d31f2d15881b202b03241fa56140ffe05d42de5f3124413f92243'
BASE = 'open-qa-reader/v1/'
SIZES = {'train': (2400, 600), 'calibration': (64, 32), 'held-out': (64, 32)}
TAG = re.compile(r'^</?[A-Za-z][A-Za-z0-9:-]*>$')
WORD = re.compile(r'[^\W_]+', re.UNICODE)


def hash_key(text):
    return hashlib.sha256((BASE + text).encode()).hexdigest()


def normalized(text):
    return ' '.join(WORD.findall(unicodedata.normalize('NFKC', text).casefold()))


def title_key(url):
    parsed = urlsplit(unescape(url))
    if parsed.netloc != 'en.wikipedia.org':
        return ''
    title = parse_qs(parsed.query).get('title', [''])[0]
    return unicodedata.normalize('NFC', ' '.join(title.replace('_', ' ').split())).casefold()


def context(window, low, high, left=None, right=None):
    # Truncate the window in source order while keeping the annotated answer.
    visible = []
    for i in range(low, min(high, len(window))):
        token = window[i]
        if TAG.fullmatch(token):
            continue
        token = unescape(token).strip()
        if token:
            visible.append((i, token))
    if not visible:
        return None
    answer_start = next((i for i, (position, _) in enumerate(visible) if left is not None and position >= left), None)
    answer_stop = next((i for i, (position, _) in enumerate(visible) if right is not None and position >= right), len(visible))
    if left is not None and (answer_start is None or answer_start >= answer_stop or answer_stop - answer_start > 24):
        return None
    start = max(0, (answer_start or 0) - 110)
    cursor, words, exact_start, exact_stop = 0, [], None, None
    for i in range(start, len(visible)):
        _, token = visible[i]
        if cursor + len(token) > 1050:
            break
        if i == answer_start:
            exact_start = cursor
        words.append(token)
        cursor += len(token)
        if i + 1 == answer_stop:
            exact_stop = cursor
        cursor += 1
    text = ' '.join(words)
    if len(text) < 85 or left is not None and (exact_start is None or exact_stop is None):
        return None
    answer = text[exact_start:exact_stop] if left is not None else None
    return text, answer, exact_start, exact_stop


def example(row, article, split):
    annotation, = row['annotations']
    selected = annotation['long_answer']
    low, high = selected['start_token'], selected['end_token']
    short = annotation['short_answers']
    if annotation['yes_no_answer'] != 'NONE' or len(short) > 1:
        return None
    if short:
        left, right = short[0]['start_token'], short[0]['end_token']
        if not 0 <= low <= left < right <= high or high - low > 1200:
            return None
        words = row['document_text'].split(' ', high + 1)
        if len(words) < high or words[low].lower() != '<p>' or words[high - 1].lower() != '</p>':
            return None
        result = context(words, low, high, left, right)
    elif low == -1 and high == -1:
        words = row['document_text'].split(' ', 450)
        start = next((i for i, token in enumerate(words[:350]) if token.lower() == '<p>'), None)
        if start is None:
            return None
        stop = next((i for i in range(start + 1, len(words)) if words[i].lower() == '</p>'), None)
        if stop is None:
            return None
        result = context(words, start, stop + 1)
    else:
        return None
    if result is None:
        return None
    text, answer, start, end = result
    if answer is not None and not normalized(answer):
        return None
    question = row['question_text']
    if not 8 <= len(question) <= 280:
        return None
    return dict(id=str(row['example_id']), article=article, sourceUrl=unescape(row['document_url']), split=split,
                question=question, text=text, answer=answer, start=start, end=end)


def prepare(source, output, reserved):
    with source.open('rb') as file:
        if hashlib.file_digest(file, 'sha256').hexdigest() != SOURCE_SHA256:
            raise ValueError('Unexpected Natural Questions training release')
    reserves = set()
    for path in reserved:
        for row in json.loads(gzip.decompress(path.read_bytes())):
            reserves.add(title_key(row['sourceUrl']))
    groups = {key: [[], []] for key in SIZES}
    with gzip.open(source, 'rb') as file:
        for i, line in enumerate(file, 1):
            row = json.loads(line)
            article = title_key(row['document_url'])
            if not article or article in reserves:
                continue
            bucket = int(hash_key('article/' + article)[:4], 16) % 20
            split = 'calibration' if bucket == 0 else 'held-out' if bucket == 1 else 'train'
            selected = example(row, article, split)
            if selected:
                groups[split][int(selected['answer'] is None)].append(selected)
            if i % 100000 == 0:
                print(f'Scanned {i} original train rows', flush=True)
    if i != 307373:
        raise ValueError('Unexpected natural questions count')
    used_questions, used_passages, used_articles = set(), set(), set()
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('x') as file:
        for split in ['held-out', 'calibration', 'train']:
            for group, quota in zip(groups[split], SIZES[split]):
                count = 0
                for row in sorted(group, key=lambda row: hash_key('select/' + row['id'])):
                    question, text = normalized(row['question']), normalized(row['text'])
                    if question in used_questions or text in used_passages or row['article'] in used_articles:
                        continue
                    used_questions.add(question)
                    used_passages.add(text)
                    used_articles.add(row['article'])
                    file.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
                    count += 1
                    if count == quota:
                        break
                if count != quota:
                    raise ValueError(f'Only selected {count} of {quota} for {split}')
    print(f'Wrote {sum(sum(quota) for quota in SIZES.values())} train-only examples; reserved {len(reserves)} English panel articles')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--reserve', type=Path, action='append', default=[])
    args = parser.parse_args()
    prepare(args.source, args.output, args.reserve)
