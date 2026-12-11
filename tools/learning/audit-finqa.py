"""Audit the pinned FinQA training release; never execute the full upstream module."""
from pathlib import Path
import argparse,ast,collections,json,hashlib,time
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('directory',type=Path)
parser.add_argument('--output',type=Path)
audit_options=parser.parse_args()
root=audit_options.directory.resolve()
expected={
 'dataset/train.json':'49f237eb9779b569473b26b08048867d04635a7cc39ad6a7a5664c55bb428db6',
 'code/evaluate/evaluate.py':'845cd131cab843eceff256cf6d392978cc470a7da4a80107beb56027fdca5c13',
 'code/generator/operation_list.txt':'1999eb4f158595f2aa3830efae97696872057fed238665083f98be9fc7f9588c'
}
for filename,digest in expected.items():
 if hashlib.sha256((root/filename).read_bytes()).hexdigest()!=digest:
  raise ValueError('Changed pinned input: '+filename)
for name in ['dev.json','test.json','private_test.json']:
 if (root/'dataset'/name).exists():raise ValueError('Use a training-only intake directory')
source=(root/'code/evaluate/evaluate.py').read_text();parsed=ast.parse(source)
keep={'str_to_num','process_row','eval_program','program_tokenization'}
functions=[node for node in parsed.body if isinstance(node,ast.FunctionDef) and node.name in keep]
assert {node.name for node in functions}==keep
assert not any(isinstance(node,(ast.Import,ast.ImportFrom,ast.Global,ast.Nonlocal)) for fn in functions for node in ast.walk(fn))
allowed={'float':float,'int':int,'str':str,'len':len,'sum':sum,'min':min,'max':max,'round':round,'enumerate':enumerate,'ValueError':ValueError}
namespace={'__builtins__':allowed,'all_ops':(root/'code/generator/operation_list.txt').read_text().splitlines()}
exec(compile(ast.fix_missing_locations(ast.Module(body=functions,type_ignores=[])),'pinned-finqa-evaluator-fragment','exec'),namespace)
rows=json.loads((root/'dataset/train.json').read_bytes());started=time.perf_counter()
counts=collections.Counter();operators=collections.Counter();lengths=collections.Counter();depths=collections.Counter();shapes=collections.Counter();exceptions=collections.Counter();issues=[];duplicate_ids=[];seen=set();missing={}
for row in rows:
 q=row['qa'];rid=row['id']
 if rid in seen:duplicate_ids.append(rid)
 seen.add(rid)
 for field in ['pre_text','post_text','table']:
  if field not in row:missing[field]=missing.get(field,0)+1
 try:
  tokens=namespace['program_tokenization'](q['program']);flat=tokens[:-1]
  assert len(flat)%4==0
  nodes=[];node_depth=[]
  for index in range(len(flat)//4):
   op,a,b,end=flat[index*4:index*4+4];assert op.endswith('(') and end==')';op=op[:-1];assert op in namespace['all_ops']
   args=[];children=[]
   for arg in [a,b]:
    if arg.startswith('#'):
     ref=int(arg[1:]);assert 0<=ref<index;args.append(['step',ref]);children.append(ref)
    elif arg.startswith('const_'):args.append(['constant',arg])
    else:args.append(['table-key' if op.startswith('table_') else 'literal-input'])
   nodes.append([op,args]);node_depth.append(1+max((node_depth[child] for child in children),default=0));operators[op]+=1
  assert nodes
  shape=json.dumps(nodes,separators=(',',':'));shapes[shape]+=1;lengths[len(nodes)]+=1;depths[node_depth[-1]]+=1
 except Exception as error:
  counts['parse-or-dag-rejected']+=1;issues.append({'id':rid,'reason':'parse-or-dag-rejected','error':type(error).__name__});continue
 try:
  invalid,result=namespace['eval_program'](tokens,row['table'])
 except Exception as error:
  counts['evaluator-exception']+=1;exceptions[type(error).__name__]+=1;issues.append({'id':rid,'reason':'evaluator-exception','error':type(error).__name__});continue
 if invalid:
  counts['invalid-execution']+=1;issues.append({'id':rid,'reason':'invalid-execution'})
 elif result==q['exe_ans']:
  counts['matches-annotated-execution']+=1
 else:
  counts['execution-answer-disagreement']+=1
  issues.append({'id':rid,'reason':'execution-answer-disagreement','computed':result,'annotated':q['exe_ans']})
elapsed=time.perf_counter()-started
report={'sourceRevision':'0f16e2867befa6840783e58be38c9efb9229d742','sourceTrainSha256':hashlib.sha256((root/'dataset/train.json').read_bytes()).hexdigest(),'rows':len(rows),'uniqueIds':len(seen),'duplicateIds':duplicate_ids,'missingObservationFields':missing,'programs':dict(counts),'operators':dict(operators),'programLengths':dict(sorted(lengths.items())),'terminalDependencyDepth':dict(sorted(depths.items())),'distinctOrderedOperationAndReferenceSkeletons':len(shapes),'distinctShapesWithAtLeast10Examples':sum(n>=10 for n in shapes.values()),'largestShapeExamples':sorted(shapes.values(),reverse=True)[:10],'elapsedSeconds':elapsed,'rowsPerSecond':len(rows)/elapsed,'executedSourceFunctions':sorted(keep),'evaluatorSha256':hashlib.sha256(source.encode()).hexdigest(),'annotationIssues':issues,'limitations':['Execution/annotation consistency is not independent semantic correctness.','Skeletons hide literal values and table keys; repeated literals do not establish shared source identity.','This audit does not train a model, solve English, execute the ReAct planner or install data in inference.','Only train was downloaded; dev/test/private data remain absent.','No LLM or model API is used.']}
(audit_options.output or root/'train-audit.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:report[k] for k in ['rows','uniqueIds','programs','operators','programLengths','terminalDependencyDepth','distinctOrderedOperationAndReferenceSkeletons','distinctShapesWithAtLeast10Examples','largestShapeExamples','elapsedSeconds','rowsPerSecond']}))
