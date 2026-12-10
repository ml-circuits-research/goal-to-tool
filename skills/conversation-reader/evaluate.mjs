import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {zipSync} from 'fflate';
import {parseSop} from '../../lib/sop.mjs';
import {makeCorpus} from './corpus.mjs';
import {createConversationReader,createReadingSource,loadConversationReaderZip} from './index.mjs';
import {loadRelationModel,relationLogits} from './model.mjs';
import {words} from './language.mjs';

if(!process.argv[2])throw Error('Expected the trained experiment directory');
const directory=resolve(process.argv[2]);
const split=process.argv[3]==='--conflict-audit'?'conflict-audit':'test';
const grid=[.7,.8,.9,.95,.97,.98,.99,.995];
const sha=value=>createHash('sha256').update(value).digest('hex');
const train=makeCorpus('train'),validation=makeCorpus('validation'),test=makeCorpus(split);
const encoder=new TextEncoder();
const masked=fact=>words(fact.predicate).filter(word=>word!=='not'&&word!=='never').join(' ');
const inventory=groups=>new Set(groups.flatMap(group=>group.facts.map(masked)));
const trainPredicates=inventory(train);
const splitAudit={
  trainGroups:train.length,validationGroups:validation.length,testGroups:test.length,
  trainPredicates:trainPredicates.size,
  overlappingValidationPredicates:[...inventory(validation)].filter(p=>trainPredicates.has(p)).length,
  overlappingTestPredicates:[...inventory(test)].filter(p=>trainPredicates.has(p)).length,
  syntheticTestDigest:sha(JSON.stringify(test)),
};
const names=new Set();
for(const groups of [train,validation,test])for(const group of groups){
  for(const anchor of new Set(group.facts.flatMap(fact=>[fact.subject,fact.object]))){
    if(names.has(anchor))throw Error('An entity anchor occurs in multiple source groups');
    names.add(anchor);
  }
}
async function load(mode){
  const root=resolve(directory,mode);
  const metadata=await readFile(resolve(root,'model.json'),'utf8');
  const bytes=await readFile(resolve(root,'weights.f32'));
  return { metadata,bytes,model:loadRelationModel(metadata,bytes),root };
}
const linear=await load('linear'),neural=await load('neural');
for(const {model,root} of [linear,neural]){
  const parity=JSON.parse(await readFile(resolve(root,'parity.json'),'utf8'));
  const actual=train[0].facts.slice(0,4).map(fact=>relationLogits(model,masked(fact)));
  if(actual.some((row,index)=>row.some((value,j)=>Math.abs(value-parity[index][j])>0.00002)))
    throw Error('Torch and JavaScript inference disagree');
}

const auditSource=await readFile(new URL(split==='test'?'./natural-audit.sop':'./second-audit.sop',import.meta.url),'utf8');
const audit=new Map();
for(const wire of parseSop(auditSource).wires){
  if(wire.type==='reader.source')audit.set(wire.id.$ref,{id:wire.id.$ref,text:wire.text,turns:[]});
  else{
    const group=audit.get(wire.source.$ref);
    const start=wire.evidence===undefined?-1:group.text.indexOf(wire.evidence);
    if(wire.answer!=='unknown'&&start<0)throw Error('Missing literal natural evidence');
    group.turns.push({question:wire.question,answer:wire.answer,
      evidence:start<0?[]:[{start,end:start+wire.evidence.length}]});
  }
}

async function evaluate(groups,options){
  const applied=[];
  let totalMs=0;
  for(const group of groups){
    const readingSource=createReadingSource();
    let source=await readingSource.set(group.text);
    const reader=createConversationReader({readingSource,...options});
    for(const [index,turn] of group.turns.entries()){
      if(turn.replace)source=await readingSource.set(group.text+' This is another edition.');
      const start=performance.now();
      const result=reader.answer({text:turn.question,sourceId:source.id,turn:index+1});
      totalMs+=performance.now()-start;
      const emitted=result.answer!=='unknown';
      const citation=emitted&&result.evidence[0];
      const grounded=Boolean(citation&&citation.sourceId===source.id&&
        source.text.slice(citation.start,citation.end)===citation.text&&
        turn.evidence.some(span=>span.start===citation.start&&span.end===citation.end));
      const correct=result.answer===turn.answer&&(!emitted||grounded);
      applied.push({group:group.id,index,expected:turn.answer,actual:result.answer,emitted,grounded,correct,
        pronoun:Boolean(turn.pronoun??/^(?:and )?(?:is|does) it\b/iu.test(turn.question)),reason:result.reason});
    }
  }
  const emitted=applied.filter(row=>row.emitted), unknown=applied.filter(row=>row.expected==='unknown');
  const yes=applied.filter(row=>row.expected==='yes'), no=applied.filter(row=>row.expected==='no');
  const format=cases=>({correct:cases.filter(row=>row.correct).length,total:cases.length});
  const perSource=groups.map(group=>applied.filter(row=>row.group===group.id));
  const sourceMacroAccuracy=perSource.reduce((sum,rows)=>sum+rows.filter(row=>row.correct).length/rows.length,0)/perSource.length;
  return {applied,total:format(applied),yes:format(yes),no:format(no),unknown:format(unknown),
    explicit:format(emitted),precision:emitted.length?emitted.filter(row=>row.correct).length/emitted.length:null,
    falseEmissionsOnUnknown:unknown.filter(row=>row.emitted).length,
    pronoun:format(applied.filter(row=>row.pronoun)),sourceMacroAccuracy,invalid:applied.filter(row=>row.reason==='unsupported-question').length,
    meanAnswerMs:totalMs/applied.length};
}

async function calibrate(model) {
  const evaluations=[];
  for(const threshold of grid){
    const result=await evaluate(validation,{model,threshold});
    evaluations.push({threshold,correct:result.total.correct,precision:result.precision,explicit:result.explicit.total});
  }
  const picked=evaluations.filter(row=>row.precision>=.98)
    .sort((a,b)=>b.correct-a.correct||b.explicit-a.explicit||b.threshold-a.threshold)[0];
  return {grid:evaluations,threshold:picked?.threshold??1,metPrecision:Boolean(picked)};
}
const calibrated={linear:await calibrate(linear.model),neural:await calibrate(neural.model)};
const methods=[
  ['anchor-only',{scorer:()=>1,threshold:1}],
  ['lexical',{threshold:1}],
  ['linear',{model:linear.model,threshold:calibrated.linear.threshold}],
  ['neural',{model:neural.model,threshold:calibrated.neural.threshold}],
];
const results={};
for(const [name,options] of methods) {
  const synthetic=await evaluate(test,options), natural=await evaluate([...audit.values()],options);
  results[name]={synthetic,natural};
  process.stderr.write(`${name}: synthetic ${synthetic.total.correct}/${synthetic.total.total}, natural ${natural.total.correct}/${natural.total.total}\n`);
}
const zip=zipSync({
  'model.json':encoder.encode(JSON.stringify({...JSON.parse(neural.metadata),threshold:calibrated.neural.threshold},null,2)+'\n'),
  'weights.b64':encoder.encode(neural.bytes.toString('base64')),
},{mtime:new Date(2000,0,1)});
const packaged=await loadConversationReaderZip(zip);
if(packaged.threshold!==calibrated.neural.threshold)throw Error('Packaged threshold mismatch');
await writeFile(resolve(directory,'conversation-reader.zip'),zip);
const aggregate=({applied,...record})=>record;
const summary={
  splitAudit,naturalDigest:sha(auditSource),calibrated,
  artifact:{sha256:sha(zip),bytes:zip.length,parameters:packaged.parameters,trainingDigest:packaged.trainingDigest},
  results:Object.fromEntries(Object.entries(results).map(([method,{synthetic,natural}])=>[
    method,{synthetic:aggregate(synthetic),natural:aggregate(natural),naturalOutcomes:natural.applied},
  ])),
};
await writeFile(resolve(directory,split==='test'?'results.json':'conflict-audit.json'),JSON.stringify(summary,null,2)+'\n');
