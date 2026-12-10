"""Export a locally fitted MiniLM reader and package it with the matching WASM runtime."""
import argparse
import hashlib
import importlib.util
import json
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import BertForQuestionAnswering

SKILL = Path(__file__).resolve().parent
BASELINE = SKILL.parent / 'passage-qa'


def export(checkpoint, output):
    output.mkdir(parents=True, exist_ok=False)
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location('span_export', BASELINE / 'export-model.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    model, loading = BertForQuestionAnswering.from_pretrained(
        checkpoint, local_files_only=True, output_loading_info=True, attn_implementation='eager')
    if loading['missing_keys'] or loading['mismatched_keys'] or model.qa_outputs.out_features != 2:
        raise ValueError('Checkpoint has no trained span head')
    names = ['input_ids', 'attention_mask', 'token_type_ids', 'start_logits', 'end_logits']
    sample = torch.ones(1, 32, dtype=torch.int64)
    graph = output / 'model.fp32.onnx'
    quant = output / 'model.int8.onnx'
    torch.onnx.export(module.Logits(model.eval()), (sample, sample, torch.zeros_like(sample)), graph,
                      input_names=names[:3], output_names=names[3:],
                      dynamic_axes={name: {0: 'batch', 1: 'tokens'} for name in names},
                      opset_version=17, dynamo=False)
    quantize_dynamic(graph, quant, weight_type=QuantType.QInt8, per_channel=True,
                     op_types_to_quantize=['MatMul', 'Gather'])
    with ZipFile(BASELINE / 'source' / 'passage-qa-assets.zip') as original:
        originals = {name: original.read(name) for name in (
            'ort.wasm', 'vocab.txt', 'NOTICE.txt', 'ORT-LICENSE.txt', 'MINILM-LICENSE.txt', 'ORT-ThirdPartyNotices.txt')}
    if originals['vocab.txt'] != (checkpoint / 'vocab.txt').read_bytes():
        raise ValueError('Fitting changed the fixed word-piece vocabulary')
    files = {**originals, 'model.int8.onnx': quant.read_bytes(), 'OPEN-QA-NOTICE.txt': (SKILL / 'ATTRIBUTION.txt').read_bytes()}
    digest = lambda payload: hashlib.sha256(payload).hexdigest()
    assets = output / 'open-qa-reader-assets.zip'
    with ZipFile(assets, 'x', compression=ZIP_DEFLATED, compresslevel=6) as archive:
        for name, payload in files.items():
            entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, payload, compress_type=ZIP_DEFLATED, compresslevel=6)
    config = {name: digest(files[name]) for name in ('ort.wasm', 'vocab.txt', 'model.int8.onnx')}
    (output / 'assets.json').write_text(json.dumps(dict(hashes=config, zipSha256=digest(assets.read_bytes()))) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('checkpoint', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    export(args.checkpoint, args.output)
