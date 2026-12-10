"""Read selected full articles by ID from a pinned independently sourced release."""
import hashlib
import json
import sys
from pathlib import Path
from pyarrow.parquet import ParquetFile

source = Path(sys.argv[1])
request = json.load(sys.stdin)
with source.open("rb") as stream:
    if hashlib.file_digest(stream, "sha256").hexdigest() != request["sha256"]:
        raise ValueError("Source parquet digest mismatch")
keep = set(request["articles"])
selected = {}
byte_count = 0
rows = 0
for batch in ParquetFile(source).iter_batches(batch_size=2048, columns=["id", "text"]):
    for item in batch.to_pylist():
        text = item["text"]
        rows += 1
        byte_count += len(text.encode("utf-8"))
        if str(item["id"]) in keep:
            selected[str(item["id"])] = text
if set(selected) != keep:
    raise ValueError("A ranked article was absent from the source snapshot")
json.dump({"articles": selected, "sourceBytes": byte_count, "rows": rows}, sys.stdout)
