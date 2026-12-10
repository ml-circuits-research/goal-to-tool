import argparse
import json,hashlib
from pathlib import Path
parser=argparse.ArgumentParser(description='Freeze disjoint WikiSQL panels from table IDs and original questions.')
parser.add_argument('data',type=Path)
parser.add_argument('output',type=Path)
args=parser.parse_args()
seed='wikisql-schema-role-v1'
pinned={
 'train.jsonl':'b52247eab1ea56bd5d181b54814449495740df52492193f36926bdc2ee822488',
 'dev.jsonl':'61a857df71dc3c72185d57b3ea9b6df906e8a55fa78daa590edb87fc42871b7c'
}
def read(name):
 raw=(args.data/name).read_bytes()
 if hashlib.sha256(raw).hexdigest()!=pinned[name]:
  raise ValueError('Changed original WikiSQL release: '+name)
 return [json.loads(line) for line in raw.splitlines()]
def digest(text):
 return hashlib.sha256(text.encode()).hexdigest()
def pick(split,limit,bucket=None):
 rows=read(split+'.jsonl')
 ids={row['table_id'] for row in rows}
 if bucket is not None:
  ids={id for id in ids if (int(digest(seed+'/partition/'+id)[:2],16)<51)==bucket}
 candidates=sorted((digest(seed+'/'+split+'/'+row['table_id']+'/'+str(i)),i,row['table_id'])
    for i,row in enumerate(rows) if row['table_id'] in ids)
 seen=set(); selections=[]
 for _,i,id in candidates:
  if id in seen:continue
  seen.add(id)
  selections.append({'split':split,'index':i,'tableId':id,'question':rows[i]['question']})
  if len(selections)==limit:break
 if len(selections)!=limit:raise ValueError('Insufficient disjoint tables')
 return selections
out={'fit':pick('train',960,False),'calibration':pick('train',240,True),'dev':pick('dev',320)}
sets=[{r['tableId'] for r in rows} for rows in out.values()]
assert not (sets[0]&sets[1] or sets[0]&sets[2] or sets[1]&sets[2])
idx={k:[(r['split'],r['index'],r['tableId']) for r in v] for k,v in out.items()}
print(digest(json.dumps(idx,ensure_ascii=False,separators=(',',':'))))
args.output.mkdir(parents=True,exist_ok=True)
(args.output/'panel.local.json').write_text(json.dumps(out))
