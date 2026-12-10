"""Train small independent lexical encoders on synthetic anchored predicates."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import time

os.environ["CUDA_VISIBLE_DEVICES"] = ""
import torch
from torch import nn


def train(data, destination):
    torch.set_num_threads(2)
    torch.manual_seed(29817)
    torch.use_deterministic_algorithms(True)
    raw = data.read_bytes()
    rows = json.loads(raw)
    values = torch.tensor([row["features"] for row in rows], dtype=torch.float32)
    labels = torch.tensor([row["label"] for row in rows], dtype=torch.long)
    counts = labels.bincount(minlength=6).clamp(min=1)
    weights = (len(labels) / (6 * counts)).to(torch.float32)
    for mode in ("linear", "neural"):
        torch.manual_seed(29817)
        if mode == "linear":
            layers = [nn.Linear(768, 6)]
        else:
            layers = [nn.Linear(768, 32), nn.Linear(32, 6)]
        model = nn.Sequential(*layers) if mode == "linear" else nn.Sequential(layers[0], nn.Tanh(), layers[1])
        optimizer = torch.optim.AdamW(model.parameters(), lr=0.004, weight_decay=0.003)
        started = time.perf_counter()
        for epoch in range(24):
            order = torch.randperm(len(labels))
            for indices in order.split(128):
                loss = nn.functional.cross_entropy(model(values[indices]), labels[indices], weight=weights)
                optimizer.zero_grad()
                loss.backward()
                optimizer.step()
        root = destination / mode
        root.mkdir(parents=True, exist_ok=True)
        metadata = {"version": 1, "mode": mode, "dimension": 768, "classes": 6,
                    "hidden": 0 if mode == "linear" else 32, "trainingDigest": hashlib.sha256(raw).hexdigest()}
        (root / "model.json").write_text(json.dumps(metadata, indent=2) + "\n")
        with (root / "weights.f32").open("wb") as output:
            for layer in layers:
                for tensor in (layer.weight, layer.bias):
                    floats = tensor.detach().flatten().tolist()
                    output.write(struct.pack(f"<{len(floats)}f", *floats))
        with torch.no_grad():
            (root / "parity.json").write_text(json.dumps(model(values[:4]).tolist()) + "\n")
        print(f"{mode}: 24 epochs, {time.perf_counter() - started:.2f}s, {sum(p.numel() for p in model.parameters())} parameters",
              flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("train", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    train(args.train, args.output)
