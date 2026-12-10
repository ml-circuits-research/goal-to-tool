"""Stream exact cosine article rankings for frozen, unmodified query strings."""
import argparse
import json
from pathlib import Path
import sys

import joblib
import numpy as np
from sklearn.preprocessing import normalize

parser = argparse.ArgumentParser()
parser.add_argument("fitted", type=Path)
args = parser.parse_args()
vectorizer, decomposition = joblib.load(args.fitted / "projection.joblib")
vectors = np.load(args.fitted / "articles.npy", mmap_mode="r", allow_pickle=False)
ids = (args.fitted / "ids.txt").read_text().splitlines()
if vectors.shape != (len(ids), 96) or len(set(ids)) != len(ids) or vectors.dtype != np.float32:
    raise ValueError("Invalid fitted latent article matrix")

questions = json.load(sys.stdin)
if not isinstance(questions, list) or any(not isinstance(q, str) for q in questions):
    raise ValueError("Expected unchanged question strings")
rankings = []
for offset in range(0, len(questions), 32):
    terms = vectorizer.transform(questions[offset:offset + 32])
    queries = normalize(decomposition.transform(terms), copy=False)
    scores = queries @ vectors.T
    for row, count in zip(scores, terms.getnnz(axis=1)):
        if count == 0:
            rankings.append([])
            continue
        if not np.isfinite(row).all():
            raise ValueError("Nonfinite latent similarity")
        cut = np.partition(row, -20)[-20]
        above = np.flatnonzero(row > cut)
        boundary = np.flatnonzero(row == cut)[:20 - len(above)]
        chosen = np.concatenate((above, boundary))
        ranking = chosen[np.lexsort((chosen, -row[chosen]))]
        rankings.append([ids[i] for i in ranking])
json.dump(rankings, sys.stdout, separators=(",", ":"))
