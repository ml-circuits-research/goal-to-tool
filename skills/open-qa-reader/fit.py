"""Fine-tune the licensed MiniLM model on annotated spans and real null decoys."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import random
import time

import torch
from transformers import BertForQuestionAnswering, BertTokenizerFast, get_linear_schedule_with_warmup

MODEL_DIGESTS = {
    'config.json': '688d980e03e028843d378fb3bf9919dc4b677b24e2a6ef37c97815d5c056151b',
    'model.safetensors': '240478c7251d5e55be35feb47177054b960259b9328af662ea3cee87ce9755a6',
    'vocab.txt': '07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3',
}
SEED = 3837641
WIDTH = 256


def verified(checkpoint):
    for name, expected in MODEL_DIGESTS.items():
        with (checkpoint / name).open('rb') as file:
            actual = hashlib.file_digest(file, 'sha256').hexdigest()
        if actual != expected:
            raise ValueError('Unexpected starting checkpoint file: ' + name)


def examples(data, vocabulary):
    rows = [json.loads(line) for line in data.read_text().splitlines()]
    tokenizer = BertTokenizerFast(vocab_file=str(vocabulary))
    labels, encoded = [], []
    for begin in range(0, len(rows), 128):
        batch = rows[begin:begin + 128]
        result = tokenizer([row['question'] for row in batch], [row['text'] for row in batch],
                           max_length=WIDTH, truncation='only_second', return_offsets_mapping=True)
        for i, row in enumerate(batch):
            begin_token, end_token = 0, 0
            if row['start'] is not None:
                sequence = result.sequence_ids(i)
                positions = [(j, offset) for j, offset in enumerate(result['offset_mapping'][i])
                             if sequence[j] == 1 and offset[0] < offset[1]]
                begin_token = next((j for j, (start, stop) in positions if start <= row['start'] < stop), None)
                end_token = next((j for j, (start, stop) in positions if start < row['end'] <= stop), None)
                if begin_token is None or end_token is None or end_token < begin_token:
                    continue
            labels.append((begin_token, end_token, row['origin'], row['id']))
            encoded.append({key: result[key][i] for key in ('input_ids', 'attention_mask', 'token_type_ids')})
    return tokenizer, encoded, labels, len(rows)


def grouped_examples(labels, batch_size, generator, ranking):
    if not ranking:
        ids = list(range(len(labels)))
        generator.shuffle(ids)
        return [[ids[at:at + batch_size]] for at in range(0, len(ids), batch_size)]
    questions = defaultdict(list)
    for i, (_, _, _, identity) in enumerate(labels):
        questions[identity].append(i)
    groups = list(questions.values())
    generator.shuffle(groups)
    width = max(1, batch_size // max(map(len, groups)))
    return [groups[at:at + width] for at in range(0, len(groups), width)]


def group_loss(result, batch, target, sizes, kinds, left, right):
    positions = batch['token_type_ids'].bool() & batch['attention_mask'].bool() & (batch['input_ids'] != 102)
    start, end = result.start_logits.float(), result.end_logits.float()
    floor = torch.finfo(start.dtype).min / 2
    span = start.masked_fill(~positions, floor).amax(dim=1) + end.masked_fill(~positions, floor).amax(dim=1)
    exact = start.gather(1, left[:, None])[:, 0] + end.gather(1, right[:, None])[:, 0]
    margins = torch.where(target, exact, span) - start[:, 0] - end[:, 0]
    losses, offset = [], 0
    for size in sizes:
        choices = torch.cat((margins.new_zeros(1), margins[offset:offset + size]))
        label = next((i + 1 for i, kind in enumerate(kinds[offset:offset + size]) if kind == 'gold'), 0)
        losses.append(torch.logsumexp(choices, dim=0) - choices[label])
        offset += size
    return torch.stack(losses).mean()


def fit(source, input_file, output, epochs, batch_size, ranking=0, resume=None, matched=False):
    clock = time.monotonic()
    if not torch.cuda.is_available():
        raise RuntimeError('This fitting recipe requires CUDA')
    torch.manual_seed(SEED)
    generator = random.Random(SEED)
    verified(source)
    tokenizer, encoded, labels, original_count = examples(input_file, source / 'vocab.txt')
    counts = Counter(origin for _, _, origin, _ in labels)
    if not counts['gold'] or not counts['retrieved-negative'] or not (matched or counts['annotated-null']):
        raise ValueError('QA fitting requires annotated gold, annotated null, and real retrieved negatives')
    report = dict(inputRows=original_count, trainingRows=dict(counts), clipped=original_count - len(labels),
                  epochs=epochs, batchSize=batch_size, width=WIDTH, seed=SEED, learningRate=2e-5,
                  nullWeight=0.55, rankingWeight=ranking, resumed=resume is not None, gpu=torch.cuda.get_device_name(0), torchVersion=torch.__version__)
    print(json.dumps(report), flush=True)
    model, loading = BertForQuestionAnswering.from_pretrained(
        resume or source, local_files_only=True, output_loading_info=True, attn_implementation='sdpa')
    if loading['missing_keys'] or loading['mismatched_keys']:
        raise ValueError('The starting model failed to load the trained QA head')
    model = model.cuda().train()
    optimizer = torch.optim.AdamW(model.parameters(), lr=report['learningRate'], weight_decay=0.01, fused=True)
    steps = len(grouped_examples(labels, batch_size, random.Random(SEED), ranking)) * epochs
    scheduler = get_linear_schedule_with_warmup(optimizer, round(steps * 0.08), steps)
    step = 0
    for epoch in range(epochs):
        groups = grouped_examples(labels, batch_size, generator, ranking)
        train_time = time.monotonic()
        running = 0.0
        for group in groups:
            ids = [i for examples in group for i in examples]
            start, end, kinds, _ = zip(*(labels[i] for i in ids))
            padded = tokenizer.pad([encoded[i] for i in ids], padding=True, pad_to_multiple_of=8, return_tensors='pt')
            batch = {key: value.cuda() for key, value in padded.items()}
            left = torch.tensor(start, dtype=torch.long, device='cuda')
            right = torch.tensor(end, dtype=torch.long, device='cuda')
            weights = torch.tensor([1.0 if kind == 'gold' else report['nullWeight'] for kind in kinds], device='cuda')
            optimizer.zero_grad(set_to_none=True)
            with torch.autocast(device_type='cuda', dtype=torch.bfloat16):
                result = model(**batch)
                first = torch.nn.functional.cross_entropy(result.start_logits, left, reduction='none')
                last = torch.nn.functional.cross_entropy(result.end_logits, right, reduction='none')
                loss = ((first + last) * weights).sum() / (2 * weights.sum())
                if ranking:
                    loss += ranking * group_loss(result, batch, left.ne(0), list(map(len, group)), kinds, left, right)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1)
            optimizer.step()
            scheduler.step()
            running += loss.detach().item()
            step += 1
            if step % 50 == 0:
                print(f'Step {step}/{steps}, loss {loss.detach().item():.4f}', flush=True)
        print(f'Epoch {epoch + 1}, mean loss {running / len(groups):.5f}, '
              f'wall seconds {time.monotonic() - train_time:.2f}', flush=True)
    output.mkdir(parents=True, exist_ok=False)
    model.save_pretrained(output, safe_serialization=True)
    tokenizer.save_pretrained(output)
    report['wallSeconds'] = round(time.monotonic() - clock, 3)
    report['peakCudaAllocatedBytes'] = torch.cuda.max_memory_allocated()
    (output / 'fit-report.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    parser.add_argument('fitting_rows', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--epochs', type=int, default=2)
    parser.add_argument('--batch', type=int, default=32)
    parser.add_argument('--ranking', type=float, default=0)
    parser.add_argument('--resume', type=Path)
    parser.add_argument('--matched', action='store_true')
    args = parser.parse_args()
    fit(args.base, args.fitting_rows, args.output, args.epochs, args.batch, args.ranking, args.resume, args.matched)
