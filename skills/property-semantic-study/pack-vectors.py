"""Build compact portable source-only vectors from the checked complete document index."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from retrieve import checked_inputs


def pack(source, encoder, archive, directory):
    source, fingerprint = checked_inputs(source, encoder)
    fields = [row["iri"].rsplit("/", 1)[-1] for row in source["records"] for _ in row["lexical"]]
    with np.load(archive, allow_pickle=False) as stored:
        if str(stored["fingerprint"]) != fingerprint:
            raise ValueError("Index does not match the exact source and encoder")
        terms = stored["term_ids"]
        if set(terms) != set(range(len(fields))):
            raise ValueError("Index does not cover every source field")
        rows = [fields[term] for term in terms]
        vectors = stored["index"]
    if vectors.shape != (len(rows), 384):
        raise ValueError("Unexpected index shape")
    scales = np.max(np.abs(vectors), axis=1).astype("<f4") / 127
    packed = np.rint(vectors / scales[:, None]).astype("i1").tobytes()
    scaling = scales.tobytes()
    manifest = {"format": "property-vectors-v1", "revision": source["release"], "rows": rows,
                "index": hashlib.sha256(packed).hexdigest(), "scales": hashlib.sha256(scaling).hexdigest()}
    directory.mkdir()
    with (directory / "vectors.i8").open("xb") as stream:
        stream.write(packed)
    with (directory / "vectors.scales").open("xb") as stream:
        stream.write(scaling)
    with (directory / "vectors.metadata").open("x") as stream:
        json.dump(manifest, stream)
    print(json.dumps({"fields": len(fields), "rows": len(rows), "vectorBytes": len(packed),
                      "scaleBytes": len(scaling), "revision": source["release"]}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("source", "encoder", "archive", "directory"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    pack(args.source, args.encoder, args.archive, args.directory)
