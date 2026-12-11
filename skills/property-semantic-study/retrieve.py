"""Encode every lexical field and retrieve by exact cosine similarity."""
import argparse
from collections import Counter
import json
from pathlib import Path
import time

import numpy as np
import torch
from transformers import AutoModel, AutoTokenizer


def embed(texts, tokenizer, model, device, batch):
    tokens = tokenizer(texts, add_special_tokens=False, truncation=False,
                       verbose=False)["input_ids"]
    chunks = []
    for index, ids in enumerate(tokens):
        for start in range(0, max(len(ids), 1), 254):
            chunk = tokenizer.build_inputs_with_special_tokens(ids[start:start + 254])
            chunks.append((index, chunk))
    chunks.sort(key=lambda item: len(item[1]))
    vectors = np.empty((len(chunks), model.config.hidden_size), dtype=np.float32)
    with torch.inference_mode():
        for start in range(0, len(chunks), batch):
            items = [{"input_ids": ids} for _, ids in chunks[start:start + batch]]
            packed = tokenizer.pad(items, return_tensors="pt").to(device)
            result = model(**packed).last_hidden_state
            mask = packed.attention_mask.unsqueeze(-1)
            pooled = (result * mask).sum(1) / mask.sum(1).clamp(min=1)
            vectors[start:start + len(items)] = torch.nn.functional.normalize(pooled).cpu()
    return vectors, np.asarray([index for index, _ in chunks])


def retrieve(source, questions, encoder, output, device, batch):
    records = {row["id"]: row for row in source["records"]}
    rows = [json.loads(line) for line in questions.read_text().splitlines()]
    by_id = {row["id"]: row for row in rows}
    if len(rows) != len(by_id) or set(by_id) != set(records):
        raise ValueError("Generation has not accounted for every source property")
    terms, owners = [], []
    for position, row in enumerate(records.values()):
        for term in row["lexical"]:
            terms.append(term["term"])
            owners.append(position)
    query = []
    for row_id in source["confirm"]:
        row = records[row_id]
        literal = next((item["term"] for item in row["lexical"] if item["role"] == "alias"),
                       row["promptFields"]["label"])
        if literal:
            query.append((row_id, "literal", literal))
        generated = by_id[row_id]["question"]
        if generated:
            query.append((row_id, "generated", generated.replace("[SUBJECT]", "").strip()))
    tokenizer = AutoTokenizer.from_pretrained(encoder, local_files_only=True)
    model = AutoModel.from_pretrained(encoder, local_files_only=True).to(device).eval()
    started = time.monotonic()
    index, term_ids = embed(terms, tokenizer, model, device, batch)
    query_vectors, query_ids = embed([text for _, _, text in query], tokenizer, model, device, batch)
    if len(query_ids) != len(query):
        raise ValueError("Queries must fit in one encoder window")
    encoded_seconds = time.monotonic() - started
    starts = time.monotonic()
    scores = query_vectors @ index.T
    term_owners = np.asarray(owners)[term_ids]
    property_ids = list(records)
    case_rows = []
    for vector_pos, query_pos in enumerate(query_ids):
        source_id, variant, _ = query[query_pos]
        property_scores = np.full(len(records), -np.inf, dtype=np.float32)
        np.maximum.at(property_scores, term_owners, scores[vector_pos])
        best = np.argsort(-property_scores, kind="stable")[:12]
        case_rows.append({"id": source_id, "variant": variant,
                           "candidates": [property_ids[index] for index in best
                                          if np.isfinite(property_scores[index])]})
    report = {"terms": len(terms), "chunks": len(index),
              "propertiesWithoutTerms": len(records) - len(set(owners)),
              "generation": dict(Counter(row["status"] for row in rows)),
              "encodedSeconds": encoded_seconds, "exactSearchSeconds": time.monotonic() - starts,
              "queries": case_rows}
    with output.open("x") as stream:
        json.dump(report, stream)
    print(json.dumps({key: value for key, value in report.items() if key != "queries"}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("source", "questions", "encoder", "output"):
        parser.add_argument(field, type=Path)
    parser.add_argument("--device", choices=["cpu", "cuda"], default="cpu")
    parser.add_argument("--batch", type=int, default=64)
    parser.add_argument("--threads", type=int, default=4)
    args = parser.parse_args()
    torch.set_num_threads(args.threads)
    retrieve(json.loads(args.source.read_text()), args.questions, args.encoder,
             args.output, args.device, args.batch)
