# Offline MiniLM passage reranking experiment

A pretrained MS MARCO MiniLM-L6-v2 cross-encoder reranked 12,288 real query–passage pairs on an NVIDIA GB10 in 15.87 seconds. The queries came from the pinned NQ-open training file and the passages came from the independent Simple English Wikipedia lead index. The preregistered split uses 256 calibration groups and 768 held-out groups. The index completed each held-out search within the declared budgets. The model is Apache-2.0. [Protocol](PROTOCOL.md) · [MiniLM checkpoint](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2/tree/233902d25c440f23af6f7d6e94d2946bac0bee0a)

| Held-out weak alias recall | Original order | MiniLM order | Gained / lost |
| --- | ---: | ---: | ---: |
| Top 1 | 116/768 (15.1%) | 158/768 (20.6%) | 60 / 18 |
| Top 5 | 211/768 (27.5%) | 231/768 (30.1%) | 34 / 14 |
| Top 12 | 254/768 (33.1%) | 254/768 (33.1%) | 0 / 0 |

The oracle top-12 rate bounds the opportunity for this reranker on the current corpus and candidate generator. Whole-token aliases measure the opportunity to extract an answer and can appear in irrelevant contexts. The strongest calibration threshold with the required 20 offers reached 13/29 weak positives (44.8%) at `8`. No threshold met the preregistered 80% gate and no held-out relevance gate was applied.

## Extracted answer check

The same frozen extractive reader ran on each order’s first passage over the preregistered 128-question subset. The reader completed both orders in 42.85 seconds.

| Reader outcome | Original order | MiniLM order |
| --- | ---: | ---: |
| Correct offers | 1 | 2 |
| Incorrect offers | 13 | 16 |
| Abstentions | 114 | 110 |
| Exact precision among offers | 7.1% | 11.1% |

The regression in incorrect offers and the absence of an eligible gate leave the reranker as an offline experiment. A later reader or broader corpus would need an independent evaluation before deployment. The checkpoint was applied as released and its training overlap with individual NQ rows was not audited.

## Reproduction

Use the repository root and a Python environment with PyTorch and Transformers. The measured run used Node 22 and Transformers 4.57.6 with PyTorch 2.14.0+cu130. The scoring script accepts `--device cpu`. Keep scratch inputs and model weights outside the repository.

```sh
mkdir -p /tmp/gtt-mini-model
curl -fL https://raw.githubusercontent.com/google-research-datasets/natural-questions/fb26a3073b1fe636c97302890a27b491d6530130/nq_open/NQ-open.train.jsonl -o /tmp/gtt-nq-train.jsonl
for file in config.json model.safetensors special_tokens_map.json tokenizer.json tokenizer_config.json; do
    curl -fL "https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2/resolve/233902d25c440f23af6f7d6e94d2946bac0bee0a/$file" -o "/tmp/gtt-mini-model/$file" || exit
done
echo '821d1aa69520101d6e0737f78a042ae25b19e5cb9160701909d10434f4aeb0ae  /tmp/gtt-mini-model/model.safetensors' | sha256sum -c
node skills/passage-reranker/sample.mjs /tmp/gtt-nq-train.jsonl /tmp/gtt-retrieved.jsonl
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 python skills/passage-reranker/evaluate.py /tmp/gtt-retrieved.jsonl /tmp/gtt-mini-model /tmp/gtt-scored.jsonl
node skills/passage-reranker/answer-precision.mjs /tmp/gtt-scored.jsonl skills/passage-qa/dist/passage-qa-assets.zip
```

The original candidate corpus is the Simple English asset manifest from `2fa66a0` with SHA-256 `2cb94b6c4f171b661df6d616cfee91e82b40694edad3cccf11a78786a0d3a820`. For exact reader reproduction, the assembled reader ZIP had SHA-256 `b90c69ef2a9253dfa546636232077f05acc0e3d82989e60fa4a1336b0abd0413`. The passage reader skill documents its local build and assets. [Passage index](../passage-search/README.md) · [Extractive reader](../passage-qa/README.md)
