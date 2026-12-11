"""Local offline Qwen corpus generation with resumable one-row receipts."""
import argparse
import concurrent.futures
import json
from pathlib import Path
import re
from urllib.request import Request, urlopen


def extract(answer):
    answer = answer.strip()
    if answer == "SKIP":
        return None, "model-skip"
    if (not 12 <= len(answer) <= 220 or "\n" in answer or
            answer.count("[SUBJECT]") != 1 or not answer.endswith("?") or
            answer.count("?") != 1 or re.search(r"\b[QP]\d+\b|https?://", answer)):
        return None, "invalid-form"
    return answer, "generated"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--port", type=int, default=18973)
    parser.add_argument("--jobs", type=int, default=16)
    parser.add_argument("--constrained", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.jobs <= 32:
        parser.error("jobs must be in 1–32")
    records = json.loads(args.manifest.read_text())["records"]
    prompt_file = "constrained-prompt.txt" if args.constrained else "prompt.txt"
    prompt = Path(__file__).with_name(prompt_file).read_text().strip()
    grammar = Path(__file__).with_name("question.gbnf").read_text() if args.constrained else None
    endpoint = f"http://127.0.0.1:{args.port}/v1/chat/completions"
    done = set()
    if args.output.exists():
        for line in args.output.read_text().splitlines():
            row_id = json.loads(line)["id"]
            if row_id in done:
                raise ValueError("Repeated source row in output")
            done.add(row_id)
    pending = sorted((row for row in records if row["id"] not in done),
                     key=lambda row: len(json.dumps(row["promptFields"])))

    def one(row):
        fields = row["promptFields"]
        if not fields["label"] and not fields["description"]:
            return {"id": row["id"], "question": None, "status": "no-source-wording"}
        payload = {"messages": [{"role": "system", "content": prompt},
                                {"role": "user", "content": json.dumps(fields, ensure_ascii=False)}],
                   "temperature": 0, "seed": 8711, "max_tokens": 72}
        if grammar:
            payload["grammar"] = grammar
        req = Request(endpoint, json.dumps(payload).encode(),
                      {"Content-Type": "application/json"})
        with urlopen(req, timeout=120) as response:
            choice = json.load(response)["choices"][0]
        if choice["finish_reason"] == "length":
            return {"id": row["id"], "question": None, "status": "completion-cap"}
        answer = choice["message"]["content"]
        question, status = extract(json.loads(answer) if grammar else answer)
        return {"id": row["id"], "question": question, "status": status}

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as worker:
        with args.output.open("a", encoding="utf8") as out:
            for start in range(0, len(pending), 4 * args.jobs):
                for receipt in worker.map(one, pending[start:start + 4 * args.jobs]):
                    out.write(json.dumps(receipt, ensure_ascii=False) + "\n")
                    out.flush()
                    done.add(receipt["id"])
                if start % (32 * args.jobs) == 0:
                    print(f"{len(done)}/{len(records)} recorded", flush=True)


if __name__ == "__main__":
    main()
