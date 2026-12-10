"""Export and quantize the pinned deepset MiniLM model with its learned QA head."""
import argparse
import hashlib
from pathlib import Path

import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import BertForQuestionAnswering

SOURCE_DIGESTS = {
    "config.json": "688d980e03e028843d378fb3bf9919dc4b677b24e2a6ef37c97815d5c056151b",
    "model.safetensors": "240478c7251d5e55be35feb47177054b960259b9328af662ea3cee87ce9755a6",
    "vocab.txt": "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
}


class Logits(torch.nn.Module):
    def __init__(self, trained):
        super().__init__()
        self.trained = trained

    def forward(self, input_ids, attention_mask, token_type_ids):
        results = self.trained(input_ids=input_ids, attention_mask=attention_mask,
                               token_type_ids=token_type_ids)
        return results.start_logits, results.end_logits


def export(source, output):
    for name, expected in SOURCE_DIGESTS.items():
        if hashlib.sha256((source / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"{name} differs from the pinned deepset checkpoint")
    torch.set_num_threads(1)
    model, info = BertForQuestionAnswering.from_pretrained(
        source, local_files_only=True, output_loading_info=True,
        attn_implementation="eager")
    if info["missing_keys"] or info["mismatched_keys"]:
        raise ValueError(f"Checkpoint parameters failed to load: {info}")
    if model.qa_outputs.out_features != 2:
        raise ValueError("The trained model lacks the QA span head")
    graph = output / "model.fp32.onnx"
    fields = ["input_ids", "attention_mask", "token_type_ids", "start_logits", "end_logits"]
    output.mkdir(parents=True, exist_ok=True)
    sample = torch.ones(1, 32, dtype=torch.int64)
    torch.onnx.export(
        Logits(model.eval()), (sample, sample, torch.zeros_like(sample)), graph,
        input_names=fields[:3], output_names=fields[3:],
        dynamic_axes={field: {0: "batch", 1: "tokens"} for field in fields},
        opset_version=17, dynamo=False,
    )
    quantize_dynamic(graph, output / "model.int8.onnx", per_channel=True, weight_type=QuantType.QInt8,
                     op_types_to_quantize=["MatMul", "Gather"])
    (output / "vocab.txt").write_bytes((source / "vocab.txt").read_bytes())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    export(args.source, args.output)
