"""Mine exact same-paragraph candidate pairs without corpus-derived feature input."""
import argparse, collections, hashlib, json, re, unicodedata
from pathlib import Path

def hash(s): return hashlib.sha256(s.encode()).hexdigest()
def key(s): return unicodedata.normalize('NFKC',s).casefold().strip()
def normalized(s): return ' '.join(re.findall(r'\w+',key(s)))
BOUNDARY=re.compile(r'(?<=[.!?])\s+(?=[A-Z0-9"“])')
NAME=re.compile(r"\b(?:[A-Z][a-z][A-Za-z’'-]*)(?:[ \t]+[A-Z][a-z][A-Za-z’'-]*){0,4}\b")
NUMBER=re.compile(r'(?<![\w])\d{1,4}(?:[.,]\d{1,3})*(?![\w])')
WH=re.compile(r'^\W*(?:who|what|when|where|which|whom|whose|how many|how much)\b',re.I)
IGNORE=set('A An The In On At This That When While Although Since Which What These Those There As After Before During Later Earlier He She They Its It However More Some Most'.split())

def sentences(text):
    ranges, cursor=[],0
    for match in BOUNDARY.finditer(text):
        ranges.append((cursor,match.start()))
        cursor=match.end()
    return ranges+[(cursor,len(text))]

def profile(span):
    if NUMBER.fullmatch(span):
        digits=re.sub(r'\D','',span)
        return ('year' if len(digits)==4 and 1000<=int(digits)<2100 else 'number',len(digits))
    if NAME.fullmatch(span) and not (set(span.split()) & IGNORE):
        return ('name',len(span.split()))
    return None

def candidate_pairs(question, context, aliases, id, article, family):
    if not WH.match(question) or len(question)>240 or question.count('?')>1:return
    boxes=sentences(context)
    accepted={normalized(answer['text']) for answer in aliases}
    for answer in aliases:
        value=answer['text']
        start=answer['answer_start']
        typ=profile(value)
        if typ is None or context[start:start+len(value)]!=value:continue
        span=(start,start+len(value))
        pos_idx=next((i for i,(a,b) in enumerate(boxes) if a<=span[0] and span[1]<=b),None)
        if pos_idx is None:continue
        tokens=' '+normalized(question)+' '
        negative=[]
        for pattern in [NAME,NUMBER]:
            for match in pattern.finditer(context):
                term=match.group()
                if profile(term)!=typ or normalized(term) in accepted or ' '+normalized(term)+' ' in tokens:continue
                if match.start()<span[1]+2 and span[0]-2<match.end():continue
                idx=next((i for i,(a,b) in enumerate(boxes) if a<=match.start() and match.end()<=b),None)
                if idx is None or abs(idx-pos_idx)>2:continue
                score=(idx!=pos_idx,abs(idx-pos_idx),hash(id+str(match.start())))
                negative.append((score,idx,match.span()))
        if not negative:continue
        _,neg_idx,wrong=min(negative)
        def extract(index, coords):
            a,b=boxes[index]
            return {'text':context[a:b],'start':coords[0]-a,'end':coords[1]-a}
        positive=extract(pos_idx,span)
        alternative=extract(neg_idx,wrong)
        if max(len(positive['text']),len(alternative['text']))>660:continue
        return {'id':id,'article':article,'question':question,'positive':positive,'negative':alternative,
                'type':typ[0],'order':int(span[0]<wrong[0]),'same':pos_idx==neg_idx,'corpus':family}
    return None

def collect(src,quac=False,exclude=frozenset()):
    rows=[]
    for article in src['data']:
        title=key(article['title'])
        if title in exclude:continue
        for passage in article['paragraphs']:
            for qa in passage['qas']:
                answers=[qa['orig_answer']] if quac else qa['answers']
                row=candidate_pairs(qa['question'],passage['context'],answers,qa['id'],title,'quac' if quac else 'squad')
                if row:rows.append(row)
    return sorted(rows,key=lambda x:hash('answer-evidence/v1/'+x['id']))

def balanced(rows):
    groups=collections.defaultdict(lambda:[[],[]])
    for row in rows:groups[(row['type'],row['same'])][row['order']].append(row)
    return sorted((row for xs,ys in groups.values() for row in xs[:min(len(xs),len(ys))]+ys[:min(len(xs),len(ys))]),
                  key=lambda x:hash('answer-evidence/fit-order/'+x['id']))

def main():
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['fit','transfer'])
    p.add_argument('squad')
    p.add_argument('source_or_output')
    p.add_argument('output',nargs='?')
    args=p.parse_args()
    source=json.loads(Path(args.squad).read_text(encoding='utf-8'))
    if args.mode=='fit':
        split=collections.defaultdict(list)
        for row in collect(source):
            bucket=int(hash('answer-evidence/article/v1/'+row['article'])[:2],16)
            split['held' if bucket<32 else 'calibration' if bucket<64 else 'fit'].append(row)
        result={'fit':balanced(split['fit'])[:4800],'calibration':split['calibration'][:640],
                'held':split['held'][:640]}
        output=args.source_or_output
    else:
        result={'transfer':collect(json.loads(Path(args.source_or_output).read_text(encoding='utf-8')),quac=True,
                    exclude={key(a['title']) for a in source['data']})[:640]}
        output=args.output
    with open(output,'x') as f:json.dump(result,f,ensure_ascii=False)
    for name,rows in result.items():
        print(name,len(rows),len(set(row['article'] for row in rows)),
              dict(collections.Counter((row['type'],row['same'],row['order']) for row in rows)))

if __name__=='__main__':main()
