import argparse, json, random, time
from pathlib import Path
import torch
from torch.nn.functional import binary_cross_entropy_with_logits, softplus
from safetensors.torch import save_model
from model import Compatibility, batch, tokenizer

def main():
    p=argparse.ArgumentParser()
    for key in ('data','checkpoint','out'):p.add_argument('--'+key,required=True)
    args=p.parse_args()
    torch.manual_seed(38192)
    random.seed(38192)
    torch.set_num_threads(4)
    torch.set_float32_matmul_precision('high')
    device='cuda' if torch.cuda.is_available() else 'cpu'
    print(f'device={device}',flush=True)
    tok=tokenizer(args.checkpoint)
    model=Compatibility(args.checkpoint,tok).to(device)
    query=json.loads(Path(args.data).read_text(encoding='utf-8'))['fit']
    rng=random.Random(66312)
    optimizer=torch.optim.AdamW(model.parameters(),lr=2e-5,weight_decay=.01)
    train=[]
    skipped=0
    for row in query:
        try:batch(tok,[row],'cpu')
        except ValueError:skipped+=1
        else:train.append(row)
    print(f'fit={len(train)} skipped={skipped}',flush=True)
    start=time.monotonic()
    sizes=[]
    for epoch in range(2):
        rng.shuffle(train)
        rolling=0
        for i in range(0,len(train),24):
            rows=train[i:i+24]
            encoded=batch(tok,rows,device)
            with torch.autocast(device,dtype=torch.bfloat16,enabled=device=='cuda'):
                values=model(**encoded).reshape(-1,2).float()
                ranked=softplus(values[:,1]-values[:,0]).mean()
                expected=torch.tensor([1.,0.],device=device).expand_as(values)
                loss=ranked+.25*binary_cross_entropy_with_logits(values,expected)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(),1.)
            optimizer.step()
            rolling+=loss.item()
            if (i//24)%30==0: print(f'epoch={epoch} step={i//24} loss={loss.item():.5f}',flush=True)
        sizes.append(rolling/((len(train)+23)//24))
        print(f'epoch_done={epoch} mean_loss={sizes[-1]:.5f}',flush=True)
    folder=Path(args.out)
    folder.mkdir(exist_ok=False,parents=True)
    save_model(model,folder/'compatibility.safetensors')
    report={'fit':len(train),'skipped':skipped,'seconds':time.monotonic()-start,'device':device,
            'epochs':2,'loss':sizes,'source_model':args.checkpoint}
    if device=='cuda':report['cuda_peak_bytes']=torch.cuda.max_memory_allocated()
    (folder/'training.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report),flush=True)

if __name__=='__main__':main()
