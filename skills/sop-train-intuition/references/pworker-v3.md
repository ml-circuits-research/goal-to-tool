# Reproduce the intuition v3 experiment with Ploinky Worker

Run from the goal-to-tool repository root with Node 22, the repository dependencies installed, a Ploinky Worker checkout, and an existing Python environment with NumPy. Supply a new output directory.

```sh
node skills/sop-train-intuition/scripts/run-pworker-v3.mjs \
  ../external/Ploinky-Worker/bin/pworker.mjs \
  /path/to/python-with-numpy \
  tmp/pworker-v3-offline
```

The launcher creates an isolated Ploinky Worker home under the output directory. It starts the proxy on loopback with an automatically selected port, verifies that the provider list is empty, and submits the [task](offline-v3.task.md) as one workflow row. Its three allow-listed host operations invoke the repository’s existing corpus generator, CPU NumPy trainer, and frozen evaluator. All task phases are local. The proxy has model startup disabled and requires no provider credential or GPU reservation.

The operator running this launcher authorizes those three fixed commands in the isolated home. The task supplies no command arguments. The launcher uses a fresh output directory and stops its own proxy when finished. The archived model and the operator’s existing Ploinky Worker configuration stay in place.

Inspect `job-result.json` for phase durations, `job-status.json` for request counts, `pworker/logs/` for command output, and `v3/comparison.sop` for verified solve rates and the release decision. The corpus and newly fitted models remain in the chosen output directory. Use the [v3 experiment record](../../../docs/intuition/experiment-v3.md) for the split and verifier details.

Ploinky Worker provides a durable job record and keeps the command phases together. The direct CPU commands in the experiment record remain suitable for a quick local run.

## Verified run

Ploinky Worker `ec1bf77`, Node 22.23.2, Python 3.12.3, and NumPy 2.5.3 completed workflow `job-05c5fc27069f` with one successful row, zero model requests, and $0.0000 reported cost. The measured submission-to-completion wait was 27.173 seconds. Corpus generation took 0.362 seconds, the training command took 2.540 seconds including preparation, and evaluation took 24.004 seconds.

The corpus had 408 training groups, 132 validation groups, and 90 held-out groups. The newly generated model and comparison matched the archived v3 files byte for byte. The candidate solved 60 of 90 held-out problems at budget 12, versus zero for v1. The equal-feature symbolic baseline also solved 60. V3 solved all 90 at budget 24 and accepted none of the 90 missing-premise counterfactuals. The existing release policy still applies.
