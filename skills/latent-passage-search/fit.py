"""Train an unsupervised retrieval model from independently sourced shipped articles."""
import argparse
import gzip
import json
from pathlib import Path
import joblib
import numpy as np
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize

parser = argparse.ArgumentParser()
parser.add_argument("pack", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
with gzip.open(args.pack / "manifest.json.gz", "rt") as stream:
    manifest = json.load(stream)
if manifest["sourceSha256"] != "31bded16768a47c286becd292079122f5d7d4397a17b87d4250a00ccd581e6f0":
    raise ValueError("Unexpected article source")
docs = []
ids = []
for file in sorted(args.pack.glob("r*.json.gz")):
    with gzip.open(file, "rt") as stream:
        for id_, title, _, text in json.load(stream):
            docs.append(title + " " + title + " " + text)
            ids.append(str(id_))
assert len(ids) == len(set(ids)) == manifest["articles"]
vectorizer = TfidfVectorizer(strip_accents="unicode", lowercase=True, stop_words="english",
                             min_df=3, max_features=60000, sublinear_tf=True, dtype=np.float32)
matrix = vectorizer.fit_transform(docs)
del docs
decomposition = TruncatedSVD(n_components=96, n_iter=5, random_state=173)
vectors = normalize(decomposition.fit_transform(matrix), copy=False)
args.output.mkdir(parents=True,exist_ok=True)
np.save(args.output / "articles.npy", vectors)
(args.output / "ids.txt").write_text("\n".join(ids))
joblib.dump((vectorizer, decomposition), args.output / "projection.joblib")
print(json.dumps(dict(articles=len(ids), terms=matrix.shape[1], dimensions=vectors.shape[1],
                      explainedVariance=float(decomposition.explained_variance_ratio_.sum()))))
