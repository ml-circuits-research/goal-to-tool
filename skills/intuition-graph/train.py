"""CPU training only. Model checkpoints contain no corpus or labels."""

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

WIDTH = 48
ROUNDS = 4
FEATURES = 38
ENTITY_FEATURES = 4
SEED = 90513
CHECKPOINTS = {0, 4, 8, 12, 18}


def disconnected(graph):
    """Give each premise its own symbols while preserving endpoint features."""
    entities = []
    head = []
    body = []
    for output, inputs in zip(graph["head"], graph["body"], strict=True):
        head.append(len(entities))
        entities.append(graph["entities"][output])
        body.append(list(range(len(entities), len(entities) + len(inputs))))
        entities.extend(graph["entities"][index] for index in inputs)
    return {**graph, "entities": entities, "head": head, "body": body}


def batch(graphs):
    candidates, entities, head, destinations, sources, labels = [], [], [], [], [], []
    for graph in graphs:
        c_offset, e_offset = len(candidates), len(entities)
        head.extend(e_offset + index for index in graph["head"])
        for i, incoming in enumerate(graph["body"]):
            destinations.extend([c_offset + i] * len(incoming))
            sources.extend(e_offset + index for index in incoming)
        candidates.extend(graph["candidates"])
        entities.extend(graph["entities"])
        labels.extend(graph["labels"])
    return (
        torch.tensor(candidates, dtype=torch.float32),
        torch.tensor(entities, dtype=torch.float32),
        torch.tensor(head, dtype=torch.long),
        torch.tensor(destinations, dtype=torch.long),
        torch.tensor(sources, dtype=torch.long),
        torch.tensor(labels, dtype=torch.float32),
    )


class PremiseGraph(nn.Module):
    def __init__(self):
        super().__init__()
        self.candidate = nn.Linear(FEATURES, WIDTH)
        self.entity = nn.Linear(ENTITY_FEATURES, WIDTH)
        self.premise = nn.ModuleList(nn.Linear(WIDTH * 3, WIDTH) for _ in range(ROUNDS))
        self.symbol = nn.ModuleList(nn.Linear(WIDTH * 3, WIDTH) for _ in range(ROUNDS))
        self.score = nn.Linear(WIDTH, 1)

    def forward(self, c, e, head, destinations, sources):
        def degree(index, num_nodes):
            return torch.bincount(index, minlength=num_nodes).clamp_(min=1)[:, None]

        def aggregate(values, index, normalizer):
            return values.new_zeros((len(normalizer), WIDTH)).index_add_(0, index, values) / normalizer

        c = self.candidate(c).tanh()
        e = self.entity(e).tanh()
        output_degree = degree(head, len(e))
        input_degree = degree(sources, len(e))
        body_degree = degree(destinations, len(c))
        for premise, symbol in zip(self.premise, self.symbol, strict=True):
            output = aggregate(c, head, output_degree)
            inputs = aggregate(c[destinations], sources, input_degree)
            body = aggregate(e[sources], destinations, body_degree)
            c_update = premise(torch.cat((c, body, e[head]), dim=1))
            e_update = symbol(torch.cat((e, output, inputs), dim=1))
            c = c + 0.5 * c_update.tanh()
            e = e + 0.5 * e_update.tanh()
        return self.score(c).squeeze(1)

    def layers(self):
        yield self.candidate
        yield self.entity
        for premise, symbol in zip(self.premise, self.symbol, strict=True):
            yield premise
            yield symbol
        yield self.score


def export(model, folder, mode, epoch, digest, example):
    root = folder / f"{mode}-{epoch}"
    root.mkdir(parents=True, exist_ok=True)
    metadata = {
        "format": 1, "id": f"intuition-graph-{mode}-{epoch}", "mode": mode,
        "width": WIDTH, "rounds": ROUNDS, "epoch": epoch, "trainingDigest": digest,
    }
    (root / "model.json").write_text(json.dumps(metadata, indent=2) + "\n")
    with (root / "weights.f32").open("wb") as output:
        for layer in model.layers():
            for values in (layer.weight, layer.bias):
                vector = values.detach().flatten().tolist()
                output.write(struct.pack(f"<{len(vector)}f", *vector))
    with torch.no_grad():
        (root / "parity.json").write_text(json.dumps(model(*batch([example])[:-1]).tolist()) + "\n")


def fit(args):
    torch.set_num_threads(args.threads)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(SEED)
    raw = args.dataset.read_bytes()
    dataset = [json.loads(line) for line in raw.splitlines()]
    if args.mode == "local":
        dataset = [disconnected(problem) for problem in dataset]
    digest = hashlib.sha256(raw).hexdigest()
    model = PremiseGraph()
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.0015, weight_decay=0.002)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=18, eta_min=0.00015)
    weight = torch.tensor(7.0)
    export(model, args.output, args.mode, 0, digest, dataset[0])
    start = time.perf_counter()
    for epoch in range(1, 19):
        order = torch.randperm(len(dataset)).tolist()
        accumulated = 0.0
        for start_index in range(0, len(order), 24):
            selection = [dataset[index] for index in order[start_index:start_index + 24]]
            *features, labels = batch(selection)
            scores = model(*features)
            loss = nn.functional.binary_cross_entropy_with_logits(scores, labels, pos_weight=weight)
            optimizer.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            optimizer.step()
            accumulated += loss.item()
        scheduler.step()
        if epoch in CHECKPOINTS:
            export(model, args.output, args.mode, epoch, digest, dataset[0])
        print(f"{args.mode} epoch {epoch}: accumulated loss {accumulated:.4f}; "
              f"{time.perf_counter() - start:.2f}s", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("mode", choices=("graph", "local"))
    parser.add_argument("--threads", type=int, default=2)
    fit(parser.parse_args())
