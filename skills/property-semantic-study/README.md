# Full-source semantic property retrieval

This study asks whether fixed sentence embeddings find useful schema candidates beyond published lexical lookup. It works over the full imported Wikidata vocabulary. It generates no entity facts and has no production entry point. [Frozen protocol](PROTOCOL.md)

## Reproduce

From the workspace root, set `study_path` to an empty local experiment directory, `property_db` to the pinned Wikidata vocabulary SQLite database, and `wordnet_zip` to the pinned WordNet archive needed to reproduce the earlier-family exclusion. Model files stay outside Git. Use the all-MiniLM-L6-v2 files listed in `encoder.sha256` under `$study_path/encoder`, and the Qwen GGUF under `$study_path/qwen2.5-1.5b-q8_0.gguf`. Use a local Python environment with PyTorch, Transformers and NumPy for embedding. The generator uses the Python standard library.

```bash
skill_path=goal-to-tool/skills/property-semantic-study
node "$skill_path/prepare.mjs" "$property_db" "$wordnet_zip" "$study_path/source.json"
(cd "$study_path/encoder" && sha256sum -c "$OLDPWD/$skill_path/encoder.sha256")
soplang-nlu/tools/gpu-run.sh bash "$skill_path/run-generation.sh" \
    local-llm/llama.cpp/build/bin/llama-server "$study_path"
node "$skill_path/evaluate.mjs" audit "$property_db" "$study_path/source.json" \
    "$study_path/questions.jsonl" "$study_path/blind-audit.json"
```

The fixed encoder can build the full index ahead of time using the same retrieval command with `--cache PATH --index-only`. Repeat with the same `--cache PATH` and omit `--index-only` to rank the generated questions. The local cache verifies encoder asset digests and its input manifest before reuse.

Read the blind audit before running either ranked evaluation. Check whether each generated question preserves the source relation, the subject/value direction, the indicated answer datatype and any qualification. Record verdicts in audit order as `{"rows":[{"id":1,"verdict":"faithful"}]}`, with `faithful`, `drift` or `unclear` for each case. Preserve this separate blinded verdict file before opening ranked outcomes. The generator resumes at IDs already written to the local JSONL. It never rewrites generated records or uses the user proxy. A server startup failure, malformed receipt or incomplete corpus should stop the evaluation.

```bash
python3 "$skill_path/retrieve.py" "$study_path/source.json" "$study_path/questions.jsonl" \
    "$study_path/encoder" "$study_path/rankings.json"
node "$skill_path/evaluate.mjs" evaluate "$property_db" "$study_path/source.json" \
    "$study_path/questions.jsonl" "$study_path/rankings.json" "$study_path/results.json" "$study_path/audit-verdicts.json"
```

For the separately frozen grammar-constrained condition, use a distinct experiment directory. Pass the free-generation manifest as the fourth argument to `prepare.mjs`. Supply the same GGUF asset and pass the port and `constrained` as the third and fourth arguments to `run-generation.sh`. Use the same checked encoder directory and vector cache. The model server uses only loopback and exits when that invocation finishes. [Measured results](RESULTS.md)

## How a checked hypothesis could enter planning

A relation whose role bindings and requested datatype are established by an original semantic circuit can still lack a provider-compatible property identity. A source-owned metadata discovery tool can advertise a typed candidate effect keyed by the remaining relation obligation and its scope. Input to the retriever comes from declared semantic roles and the original reading, never a fabricated complete proof or a trusted rewrite. The observation carries alternative property descriptions, datatype compatibility, score provenance and exact source release. Search stays optional and bounded, and a candidate must be verified independently before it may bind a sourced property or discharge the requested goal.

The metadata observation can guide which existing provider to test, or expose a source-attributed choice when the alternatives differ and cannot be resolved. A candidate without checked identity, role or scope stays unresolved. This study does not add time operators, literal-value query bindings or new provider effects. Retrieving a plausible property cannot supply those missing capabilities.
