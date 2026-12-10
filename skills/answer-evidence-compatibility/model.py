"""Local candidate-specific compatibility cross encoder."""
import torch
from torch import nn
from transformers import AutoModelForQuestionAnswering, AutoTokenizer

MARKERS=['[unused1]','[unused2]']
MAX_LENGTH=160

def tokenizer(checkpoint):
    tok=AutoTokenizer.from_pretrained(checkpoint,local_files_only=True,use_fast=True)
    if not tok.is_fast:
        raise ValueError('Exact span comparison requires a fast tokenizer')
    marker_ids=tok.convert_tokens_to_ids(MARKERS)
    if tok.unk_token_id in marker_ids or len(set(marker_ids))!=2:
        raise ValueError('The checkpoint lacks distinct reserved candidate tokens')
    vocab_size=len(tok)
    tok.add_special_tokens({'additional_special_tokens':MARKERS})
    if len(tok)!=vocab_size or tok.convert_tokens_to_ids(MARKERS)!=marker_ids:
        raise ValueError('Candidate tokens must retain their original vocabulary IDs')
    return tok

def mark(span):
    s=span['text']
    start,end=span['start'],span['end']
    if not (0<=start<end<=len(s)) or any(token in s for token in MARKERS):
        raise ValueError('Invalid source evidence coordinates')
    return s[:start]+' '+MARKERS[0]+' '+s[start:end]+' '+MARKERS[1]+' '+s[end:]

def batch(tok,rows,device):
    qs=[]
    ss=[]
    for row in rows:
        for label in ('positive','negative'):
            qs.append(row['question'])
            ss.append(mark(row[label]))
    inputs=tok(qs,ss,max_length=MAX_LENGTH,truncation='only_second',padding=True,return_tensors='pt')
    for token in MARKERS:
        if not ((inputs['input_ids']==tok.convert_tokens_to_ids(token)).sum(dim=1)==1).all():
            raise ValueError('Candidate marker is missing, duplicated or truncated')
    return inputs.to(device)

class Compatibility(nn.Module):
    def __init__(self,checkpoint,tok):
        super().__init__()
        source=AutoModelForQuestionAnswering.from_pretrained(checkpoint,local_files_only=True)
        self.encoder=source.base_model
        self.marker=tok.convert_tokens_to_ids(MARKERS[0])
        width=source.config.hidden_size
        self.head=nn.Sequential(nn.Dropout(.1),nn.Linear(2*width,1))

    def forward(self,**inputs):
        vectors=self.encoder(**inputs).last_hidden_state
        marked=(inputs['input_ids']==self.marker).unsqueeze(-1).to(vectors.dtype)
        candidate=(vectors*marked).sum(dim=1)
        return self.head(torch.cat([vectors[:,0],candidate],dim=-1)).squeeze(-1)
