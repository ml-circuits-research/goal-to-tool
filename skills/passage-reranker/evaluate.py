"""Score a frozen TRAIN-only passage set with the offline MS MARCO cross-encoder."""
import argparse
import json
from pathlib import Path
import re
import time
import unicodedata

import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer


def normal(text):
    return ' '.join(re.findall(r'[^\W_]+', unicodedata.normalize('NFKC', text.lower()), re.UNICODE))


def has_answer(row, passage):
    tokens = ' ' + normal(passage['text']) + ' '
    return any(' ' + alias + ' ' in tokens for alias in map(normal, row['aliases']) if alias)


def metrics(rows, reranked):
    hits = {}
    for count in (1, 5, 12):
        hits[f'hit@{count}'] = sum(any(has_answer(row, passage) for passage in
                                     (row['reranked'] if reranked else row['passages'])[:count]) for row in rows)
    return hits


def gating(rows, threshold):
    offered = [row for row in rows if row['reranked'] and row['reranked'][0]['relevanceLogit'] >= threshold]
    positives = sum(has_answer(row, row['reranked'][0]) for row in offered)
    return dict(offered=len(offered), supported=positives, precision=positives / len(offered) if offered else None)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('retrieved', type=Path)
    parser.add_argument('checkpoint', type=Path)
    parser.add_argument('scored', type=Path)
    parser.add_argument('--batch', type=int, default=48)
    parser.add_argument('--device', choices=['cpu', 'cuda'], default='cuda')
    args = parser.parse_args()
    rows = [json.loads(line) for line in args.retrieved.read_text().splitlines()]
    if len(rows) != 1024 or [row['partition'] for row in rows] != ['calibration'] * 256 + ['heldout'] * 768:
        raise ValueError('Unexpected frozen partitions')
    tokenizer = AutoTokenizer.from_pretrained(args.checkpoint, local_files_only=True)
    model = AutoModelForSequenceClassification.from_pretrained(args.checkpoint, local_files_only=True).eval().to(args.device)
    pairs = [(row, passage) for row in rows for passage in row['passages']]
    start = time.perf_counter()
    if args.device == 'cuda':
        torch.set_float32_matmul_precision('high')
    with torch.inference_mode():
        for begin in range(0, len(pairs), args.batch):
            batch = pairs[begin:begin + args.batch]
            input_ids = tokenizer([row['question'] for row, _ in batch], [p['title'] + '. ' + p['text'] for _, p in batch],
                                  padding=True, truncation='only_second', max_length=256, return_tensors='pt')
            score = model(**{key: value.to(args.device) for key, value in input_ids.items()}).logits.flatten().tolist()
            for (_, passage), value in zip(batch, score):
                passage['relevanceLogit'] = value
    duration = time.perf_counter() - start
    for row in rows:
        row['reranked'] = sorted(row['passages'], key=lambda passage: -passage['relevanceLogit'])
    calibration, heldout = rows[:256], rows[256:]
    gates = {threshold: gating(calibration, threshold) for threshold in [-8, -6, -4, -2, 0, 2, 4, 6, 8]}
    chosen = next((threshold for threshold, gate in gates.items() if gate['offered'] >= 20 and gate['precision'] >= 0.8), None)
    baseline = metrics(heldout, False)
    reranked = metrics(heldout, True)
    def hit(row, ranked, limit):
        return any(has_answer(row, p) for p in (row['reranked'] if ranked else row['passages'])[:limit])
    paired = {str(limit): {
        'gained': sum(hit(row, True, limit) and not hit(row, False, limit) for row in heldout),
        'lost': sum(hit(row, False, limit) and not hit(row, True, limit) for row in heldout),
    } for limit in (1, 5)}
    report = dict(groups=len(heldout), pairs=len(pairs), device=args.device, inferenceSeconds=round(duration, 3),
                  heldoutComplete=sum(row['complete'] for row in heldout), baseline=baseline, reranked=reranked,
                  paired=paired, calibrationThresholds=gates, threshold=chosen,
                  heldoutGate=gating(heldout, chosen) if chosen is not None else None)
    with args.scored.open('w') as file:
        for row in rows:
            file.write(json.dumps(row, ensure_ascii=False) + '\n')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
