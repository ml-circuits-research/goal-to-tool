"""Score frozen candidate pairs in a separate process from CUDA training."""
import argparse, collections, json, math, re, statistics, time
from pathlib import Path
from zipfile import ZipFile
import torch
from safetensors.torch import load_model
from transformers import AutoModelForQuestionAnswering
from model import Compatibility, MAX_LENGTH, batch, tokenizer

def contrasts(path):
    rows=[]
    with ZipFile(path) as archive:
        examples = json.loads(archive.read('contrasts.json'))
    for i,(kind,text,a,b,left,right) in enumerate(examples):
        assert text.count(a)==text.count(b)==1
        def span(value):
            start=text.index(value)
            return {'text':text,'start':start,'end':start+len(value)}
        for pos,neg,q in [(a,b,left),(b,a,right)]:
            rows.append({'id':str(i),'article':kind,'question':q,'positive':span(pos),'negative':span(neg),
                         'type':kind,'order':int(text.index(pos)<text.index(neg)),'same':True})
    return rows

def qa_inputs(tok,rows,device):
    qs=[]; text=[]; spans=[]
    for row in rows:
        for key in ['positive','negative']:
            s=row[key]
            qs.append(row['question']); text.append(s['text']); spans.append((s['start'],s['end']))
    encoded=tok(qs,text,max_length=MAX_LENGTH,truncation='only_second',padding=True,
                return_offsets_mapping=True,return_tensors='pt')
    offsets=encoded.pop('offset_mapping').tolist()
    coords=[]
    for i,(row,(start,end)) in enumerate(zip(offsets,spans)):
        area=encoded.sequence_ids(i)
        beginnings=[j for j,(lo,hi) in enumerate(row) if area[j]==1 and lo==start and hi>lo]
        ends=[j for j,(lo,hi) in enumerate(row) if area[j]==1 and hi==end and hi>lo]
        coords.append((beginnings[0],ends[-1]) if beginnings and ends else None)
    return encoded.to(device),coords

def overlap(question,span):
    omit=set('what who whom where when did do does is the a to at by an in on of it and'.split())
    tok=lambda s:set(re.findall(r'\w+',s.lower()))-omit
    value=tok(question)
    text=span['text']
    nearby=text[max(0,span['start']-42):min(len(text),span['end']+42)]
    return len(value & tok(nearby))/max(1,len(value))

def score_arrays(torch_scores):
    return torch_scores.detach().float().cpu().tolist()

def evaluate(panel,tok,base,read,device):
    scores=[]
    skipped=0
    for start in range(0,len(panel),32):
        chunk=[]
        for row in panel[start:start+32]:
            try:batch(tok,[row],'cpu')
            except ValueError:skipped+=1
            else:chunk.append(row)
        if not chunk:continue
        inputs=batch(tok,chunk,device)
        baseline,coords=qa_inputs(tok,chunk,device)
        with torch.inference_mode():
            now=time.monotonic()
            compatible=score_arrays(read(**inputs).reshape(-1,2))
            adapt_ms=1000*(time.monotonic()-now)
            now=time.monotonic()
            result=base(**baseline)
            margin=score_arrays(result.start_logits)
            end=score_arrays(result.end_logits)
            inherited=[margin[i][coord[0]]+end[i][coord[1]]-margin[i][0]-end[i][0]
                       if coord and coord[0]<=coord[1] else None for i,coord in enumerate(coords)]
            base_ms=1000*(time.monotonic()-now)
        for i,row in enumerate(chunk):
            scores.append({'id':row['id'],'type':row['type'],'same':row['same'],'order':row['order'],
                'position':[row['order'],1-row['order']],
                'lexical':[overlap(row['question'],row[key]) for key in ['positive','negative']],
                'span':inherited[2*i:2*i+2],'learned':compatible[i],
                'learned_ms':adapt_ms/len(chunk),'span_ms':base_ms/len(chunk)})
    return scores,skipped

def compare(pair):
    if any(x is None for x in pair):return None
    a,b=pair
    return 1 if a>b else .5 if a==b else 0

def gate(rows,variant):
    numeric=[row[variant] for row in rows if compare(row[variant]) is not None]
    thresholds=sorted(set(value for pair in numeric for value in pair))
    eligible=[]
    for cutoff in thresholds:
        accepts=sum(p>=cutoff for p,n in numeric)
        errors=sum(n>=cutoff for p,n in numeric)
        if accepts>=.2*len(numeric) and errors<=.05*len(numeric):
            eligible.append((accepts,-errors,cutoff))
    return max(eligible)[2] if eligible else None

def aggregate(rows,calibrated):
    report={'rows':len(rows),'methods':{}}
    for method in ['position','lexical','span','learned']:
        available=[row for row in rows if compare(row[method]) is not None]
        groups=collections.defaultdict(list)
        for row in available:groups[row['id']].append(compare(row[method]))
        classes={name:[compare(row[method]) for row in available if row[field]==value]
                 for name,field,value in [('same','same',True),('different','same',False),
                                          ('positive_earlier','order',1),('positive_later','order',0)]}
        score={'n':len(available),'pair_accuracy':statistics.mean(compare(row[method]) for row in available) if available else None,
                         'both_correct':sum(len(v)==2 and all(x==1 for x in v) for v in groups.values()),
                         'dual_groups':sum(len(v)==2 for v in groups.values()),
                         'subsets':{name:{'n':len(r),'accuracy':statistics.mean(r)} for name,r in classes.items() if r}}
        cutoff=calibrated.get(method)
        if cutoff is not None:
            score.update(threshold=cutoff,positive_accept=sum(p>=cutoff for p,n in (row[method] for row in available)),
                         negative_accept=sum(n>=cutoff for p,n in (row[method] for row in available)))
        if method+'_ms' in rows[0]:score['warm_median_batched_ms_per_pair']=statistics.median(row[method+'_ms'] for row in rows)
        report['methods'][method]=score
    return report

def main():
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['freeze','score'])
    for key in ('squad','quac','contrasts','checkpoint','weights','out'):p.add_argument('--'+key)
    args=p.parse_args()
    if args.mode=='score':
        saved=json.loads(Path(args.weights).read_text(encoding='utf-8'))
        panels=saved['panels']
        calibrated={method:gate(panels['calibration']['scores'],method) for method in ['span','learned']}
        result={'thresholds':calibrated,'panels':{name:{**aggregate(panel['scores'],calibrated),'skipped':panel['skipped']}
                                                  for name,panel in panels.items()}}
        with open(args.out,'x') as f:json.dump(result,f,indent=2)
        print(json.dumps(result,indent=2))
        return
    torch.set_num_threads(4)
    device='cuda' if torch.cuda.is_available() else 'cpu'
    tok=tokenizer(args.checkpoint)
    base=AutoModelForQuestionAnswering.from_pretrained(args.checkpoint,local_files_only=True).to(device).eval()
    read=Compatibility(args.checkpoint,tok).to(device)
    load_model(read,Path(args.weights)/'compatibility.safetensors')
    read.eval()
    squad=json.loads(Path(args.squad).read_text(encoding='utf-8'))
    inputs={'calibration':squad['calibration'],'held':squad['held'],
             'quac':json.loads(Path(args.quac).read_text(encoding='utf-8'))['transfer'],'contrasts':contrasts(args.contrasts)}
    panels={}
    start=time.monotonic()
    for name,panel in inputs.items():
        scores,skipped=evaluate(panel,tok,base,read,device)
        panels[name]={'scores':scores,'skipped':skipped}
    with open(args.out,'x') as f:json.dump({'device':device,'seconds':time.monotonic()-start,'panels':panels},f)

if __name__=='__main__':main()
