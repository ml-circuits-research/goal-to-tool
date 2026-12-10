"""Fit a small local NLI head on the pinned independently licensed SNLI partition."""
import argparse
import hashlib
import json
from pathlib import Path
import time

import pyarrow.parquet as pq
import torch
from transformers import BertForSequenceClassification, BertTokenizerFast

SNLI_SHA256 = "ef9a7b25d97390a62aeda7abe26aec8640600f50b818eaeb9107097d60ac6620"
BASE_SHA256 = {
    "config.json": "cf3179684f7c360dd6185962d480e7d426ceb8fe49f5db7b64bdc15dba0b8798",
    "pytorch_model.bin": "dab2c2bddcfb48ea430ef63fd76d46d67d704487844d967256a50dd7d7fd0a66",
    "vocab.txt": "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
}
SEED = 79151
LABELS = ["entailment", "neutral", "contradiction"]


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def collect(source):
    if checksum(source) != SNLI_SHA256:
        raise ValueError("Expected the pinned SNLI training parquet")
    splits = [[[] for _ in LABELS] for _ in range(2)]
    for batch in pq.ParquetFile(source).iter_batches(columns=["premise", "hypothesis", "label"]):
        for row in batch.to_pylist():
            label = row["label"]
            premise, hypothesis = row["premise"], row["hypothesis"]
            if label not in (0, 1, 2) or not premise or not hypothesis:
                continue
            key = " ".join(premise.casefold().split())
            digest = hashlib.sha256(("polar/1/premise/" + key).encode()).digest()
            role = int(int.from_bytes(digest[:4], "big") % 20 == 0)
            order = hashlib.sha256(b"polar/1/pair/" + premise.encode() + b"\0" + hypothesis.encode()).digest()
            splits[role][label].append((order, premise, hypothesis, label))
    def pick(groups, size):
        selected = []
        for rows in groups:
            unique = {}
            for row in rows:
                unique.setdefault(row[0], row)
            if len(unique) < size:
                raise ValueError("Insufficient disjoint licensed examples")
            selected.extend(sorted(unique.values())[:size])
        return sorted(selected)
    return pick(splits[0], 24000), pick(splits[1], 1000)


def encode(tokenizer, rows):
    inputs = tokenizer(
        [row[1] for row in rows], [row[2] for row in rows],
        padding="max_length", truncation=True, max_length=112, return_tensors="pt",
    )
    return inputs, torch.tensor([row[3] for row in rows], dtype=torch.long)


def tensors(encoded, labels, indices, device):
    width = int(encoded["attention_mask"][indices].sum(dim=1).max())
    width = min(112, ((width + 7) // 8) * 8)
    return ({key: value[indices, :width].to(device) for key, value in encoded.items()},
            labels[indices].to(device))


def train(args):
    for name, expected in BASE_SHA256.items():
        if checksum(args.base / name) != expected:
            raise ValueError(f"Unpinned base file: {name}")
    torch.set_num_threads(3)
    torch.manual_seed(SEED)
    device = torch.device(args.device)
    train_rows, audit_rows = collect(args.source)
    tokenizer = BertTokenizerFast(vocab_file=str(args.base / "vocab.txt"), do_lower_case=True)
    encoded, labels = encode(tokenizer, train_rows)
    diagnostic, targets = encode(tokenizer, audit_rows)
    model, report = BertForSequenceClassification.from_pretrained(
        args.base, local_files_only=True, output_loading_info=True, num_labels=3, attn_implementation="eager",
    )
    if set(report["missing_keys"]) - {"classifier.weight", "classifier.bias"} or report["mismatched_keys"]:
        raise ValueError(f"Encoder checkpoint did not load: {report}")
    model.config.id2label = dict(enumerate(LABELS))
    model.config.label2id = {name: i for i, name in enumerate(LABELS)}
    model.to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=5e-5, fused=device.type == "cuda")
    start = time.perf_counter()
    for epoch in range(2):
        model.train()
        losses = 0.
        for number, indices in enumerate(torch.randperm(len(labels)).split(128), 1):
            inputs, batch_labels = tensors(encoded, labels, indices, device)
            optimizer.zero_grad(set_to_none=True)
            with torch.autocast(device.type, enabled=device.type == "cuda", dtype=torch.bfloat16):
                loss = model(**inputs, labels=batch_labels).loss
            loss.backward()
            optimizer.step()
            losses += loss.detach().item()
            if number % 100 == 0:
                print(f"epoch {epoch + 1}, batch {number}, loss {losses / number:.4f}", flush=True)
        print(f"epoch {epoch + 1}: loss {losses / number:.4f}, elapsed {time.perf_counter() - start:.1f}s", flush=True)
    model.eval()
    correct = 0
    with torch.no_grad():
        for indices in torch.arange(len(targets)).split(128):
            inputs, expected = tensors(diagnostic, targets, indices, device)
            correct += (model(**inputs).logits.argmax(1) == expected).sum().item()
    args.output.mkdir(parents=True, exist_ok=True)
    model.to("cpu").save_pretrained(args.output, safe_serialization=True)
    tokenizer.save_pretrained(args.output)
    metadata = {"train":len(train_rows), "diagnostic":len(audit_rows), "diagnosticCorrect":correct,
                "trainPairDigest":hashlib.sha256(b"".join(row[0] for row in train_rows)).hexdigest(),
                "parameters":sum(param.numel() for param in model.parameters()), "device":args.device,
                "seconds":time.perf_counter()-start, "datasetSha256":SNLI_SHA256}
    (args.output / "training.json").write_text(json.dumps(metadata, indent=2) + "\n")
    print(json.dumps(metadata), flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("base", type=Path)
    cli.add_argument("source", type=Path)
    cli.add_argument("output", type=Path)
    cli.add_argument("--device", choices=["cpu", "cuda"], default="cuda")
    train(cli.parse_args())
