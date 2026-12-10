"""Export the trained three-way BERT-Tiny classifier for the portable ORT WASM backend."""
import argparse
from pathlib import Path
from shutil import copyfile

import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import BertForSequenceClassification


class Logits(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, input_ids, attention_mask, token_type_ids):
        return self.model(input_ids=input_ids, attention_mask=attention_mask, token_type_ids=token_type_ids).logits


def export(checkpoint, output):
    torch.set_num_threads(1)
    model = BertForSequenceClassification.from_pretrained(checkpoint, local_files_only=True, attn_implementation="eager")
    if list(model.config.id2label.values()) != ["entailment", "neutral", "contradiction"] or model.num_labels != 3:
        raise ValueError("Expected the fitted NLI class order")
    output.mkdir(parents=True, exist_ok=True)
    graph = output / "model.fp32.onnx"
    sample = torch.ones(1, 32, dtype=torch.int64)
    fields = ["input_ids", "attention_mask", "token_type_ids"]
    torch.onnx.export(
        Logits(model.eval()), (sample, sample, torch.zeros_like(sample)), graph,
        input_names=fields, output_names=["logits"],
        dynamic_axes={**{field:{0:"batch",1:"tokens"} for field in fields}, "logits":{0:"batch"}},
        opset_version=17, dynamo=False,
    )
    quantize_dynamic(graph, output / "model.int8.onnx", per_channel=True, weight_type=QuantType.QInt8,
                     op_types_to_quantize=["MatMul", "Gather"])
    for name in ["vocab.txt", "training.json"]:
        copyfile(checkpoint / name, output / name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    export(args.checkpoint, args.output)
