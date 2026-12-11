"""Stage pinned full-source vectors and the frozen 320-case query set for JavaScript parity."""
import argparse
import json
from pathlib import Path
import re

import numpy as np
import torch
from transformers import AutoModel, AutoTokenizer
from retrieve import checked_inputs, embed


parser = argparse.ArgumentParser(description=__doc__)
for name in ("source", "questions", "shared_vectors", "encoder", "destination"):
    parser.add_argument(name, type=Path)
args = parser.parse_args()
args.destination.mkdir(parents=True, exist_ok=True)
source, expected = checked_inputs(args.source, args.encoder)
records = {row["id"]: row for row in source["records"]}
questions = {row["id"]: row["question"] for row in
             map(json.loads, args.questions.read_text().splitlines())}
if set(records) != set(questions):
    raise ValueError("Frozen generation IDs differ")
torch.set_num_threads(4)
tokenizer = AutoTokenizer.from_pretrained(args.encoder, local_files_only=True)
model = AutoModel.from_pretrained(args.encoder, local_files_only=True).eval()
terms = [record["iri"].rsplit("/", 1)[-1] for record in records.values() for term in record["lexical"]]
with np.load(args.shared_vectors, allow_pickle=False) as packed:
    if str(packed["fingerprint"]) != expected:
        raise ValueError("Cached vector provenance differs")
    source_vectors = packed["index"]
    rows = [terms[index] for index in packed["term_ids"]]
source_vectors.astype("<f4").tofile(args.destination / "source.f32")
scales = np.max(np.abs(source_vectors), axis=1) / 127
np.rint(source_vectors / scales[:, None]).astype("i1").tofile(args.destination / "source.i8")
scales.astype("<f4").tofile(args.destination / "source-scales.f32")
cases = []
for row_id in source["confirm"]:
    row = records[row_id]
    literal = next((term["term"] for term in row["lexical"] if term["role"] == "alias"),
                   row["promptFields"]["label"])
    for variant, value in (("generated", questions[row_id]), ("literal", literal)):
        if value:
            text = re.sub(r"^For \[SUBJECT\], ", "", value).replace("[SUBJECT]", "").strip()
            cases.append({"id": row_id, "origin": row["iri"].rsplit("/", 1)[-1], "variant": variant, "text": text,
                          "tokens": tokenizer(text, add_special_tokens=False)["input_ids"]})
vectors, indexes = embed([row["text"] for row in cases], tokenizer, model, "cpu", 64)
if len(indexes) != len(cases):
    raise ValueError("Expected a single window per frozen query")
vectors[np.argsort(indexes)].astype("<f4").tofile(args.destination / "reference.f32")
(args.destination / "parity.json").write_text(json.dumps({
    "revision": source["release"], "records": {row["id"]: row["iri"].rsplit("/", 1)[-1] for row in records.values()},
    "rows": rows, "cases": cases, "confirmationCount": len(source["confirm"]),
}))
