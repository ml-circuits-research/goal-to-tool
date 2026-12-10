# Offline passage question answering

MiniLM extracts an answer from caller-supplied English passages. The ONNX QA head scores span boundaries and an unanswerable option. The reader returns the original passage substring and its UTF-16 offsets, or abstains. It walks overlapping windows, checks numeric qualifiers, and abstains when different passages produce conflicting high-margin answers. The caller selects the passages and supplies their provenance.

Build from the project dependencies with `node skills/passage-qa/build.mjs [output-directory]`. Copy both `passage-qa.mjs` and `passage-qa-assets.zip` to the static host. The ZIP is about 31.2 MB. In a browser, the host obtains the ZIP as an ArrayBuffer. In Node, read it with `node:fs/promises`. The module checks the weights, tokenizer, and WASM digests and performs inference locally.

```js
import {openPassageQA} from './passage-qa.mjs';

const reader = await openPassageQA({assets: zipBytes});
try {
    const result = await reader.answer({
        question: 'Who directed the film?',
        passages: [{
            id: 'programme-1',
            source: 'Festival programme',
            title: 'Winter season',
            text: 'The film was directed by Nora Flynn.'
        }]
    }, {signal});
    console.log(result);
} finally {
    await reader.close();
}
```

Evidence includes the passage ID, source, original span, offsets and optional title and URL. The reader accepts up to six passages totaling 16,000 UTF-16 code units and up to 12 model windows per call. Requests on a reader run serially. The `confidence` field is a monotonic transform of the model margin above the abstention threshold. It is not a calibrated probability.

## Evaluation

Run `node --test skills/passage-qa/qa.test.mjs` after building. The test verifies literal offsets, role and date decoys, duplicate IDs, cancellation, and inference with fetch disabled. Run `node skills/passage-qa/evaluate.mjs /path/to/dev-v2.0.json` against the pinned official [SQuAD 2.0 development data](https://rajpurkar.github.io/SQuAD-explorer/). The experiment partitions articles by hash and samples each split by question hash. Each split uses 48 answerable questions, 48 official unanswerable questions and 48 answerable questions paired with a different passage from the same article. For that last group the evaluator selects the paragraph with the highest query-term overlap adjusted for paragraph size, excluding paragraphs that contain an annotated answer alias.

The calibration objective awards one point per normalized exact answer, subtracts two per wrong answer to an answerable question, and subtracts three per answered negative. A margin of 10 maximized this objective among the tested thresholds.

| Split | Exact / answerable | Wrong / answerable | Abstained / answerable | False accepts / official unanswerable | False accepts / alternate paragraph |
| --- | ---: | ---: | ---: | ---: | ---: |
| Calibration | 32/48 | 1/48 | 15/48 | 1/48 | 1/48 |
| Held out | 25/48 | 3/48 | 20/48 | 5/48 | 0/48 |

Single-threaded Node CPU inference on this machine took 135 ms median and 286 ms p95 over held-out single-passage requests. ZIP loading and session creation took 563 ms. The alternate-paragraph test uses a lexical surrogate for retrieval, and its scores do not establish end-to-end search accuracy. The reader can still emit an incorrect or contextually unsupported span.

## Provenance and reproducibility

The bundled model is the [deepset MiniLM checkpoint at revision `934656c`](https://huggingface.co/deepset/minilm-uncased-squad2/tree/934656cdda79824eabf503ed56e15c01ddbdbe3f), released under CC BY 4.0. It derives from [Microsoft MiniLM](https://huggingface.co/microsoft/MiniLM-L12-H384-uncased) under MIT. The packaged copy converts the trained QA graph to ONNX opset 17 and quantizes its matrix and embedding weights to int8. The reader uses [ONNX Runtime Web 1.22.0](https://github.com/microsoft/onnxruntime/tree/v1.22.0) under MIT. See `source/NOTICE.txt` and the adjacent license files.

For model re-export, save the checkpoint's `config.json`, `model.safetensors`, and `vocab.txt` from the pinned revision to a local directory. Run `python export-model.py <checkpoint-directory> <model-output>` using PyTorch 2.14.0, transformers 4.57.6, ONNX 1.17.0 and ONNX Runtime 1.22.0. Then run `node prepare-assets.mjs <model-output> <onnxruntime-web-1.22.0-dist>` from this directory. The exporter checks the checkpoint digests and verifies that the trained QA head loaded. The normal application build uses the checked-in ZIP and requires no model downloads or Python.
