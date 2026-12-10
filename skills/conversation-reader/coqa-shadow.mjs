import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {createReadingSource,createConversationReader,loadConversationReaderZip} from './index.mjs';
import {parsePolar} from './language.mjs';

const release='8f072010702cb685510e8b077152ed4bf8215b3f';
const modelUrl=new URL('./conversation-reader.zip',import.meta.url);
const modelSha256='623b08f704abbc637297f1bff47846ba11c8f62d94893525b5bc355925d174b3';
const datasetSha256='dfa367a9733ce53222918d0231d9b3bedc2b8ee831a2845f62dfc70701f2540a';
const previous=[
  'a01f7b6112f472aab1aadffd86eda9e90f7f94dcb9f9c7a52d442e983df949dc',
  'd43feeeac722e86c66ce58bd0a0947451efcd2a2b30780e76fdf77ab6ac1d93e',
];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const group=row=>sha(row.story.normalize('NFKC').trim().replace(/\s+/gu,' '));
const ids=rows=>sha(rows.map(row=>row.id).join('\n'));
const priorRank=row=>sha('nlu-demo/coqa/conversation/v1/'+row.id);
const shadowRank=row=>sha('conversation-reader/coqa-shadow/v1/'+row.source+'\n'+group(row)+'\n'+row.id);
const polar=/^(?:(?:and|but)[, ]+\s*)?(?:is|are|was|were|do|does|did|has|have|had|can|could|will|would|should)\b/iu;

export function selectCoqa(rows){
  const eligible=rows.filter(row=>row.story.length>0&&row.story.length<=10000&&
    row.questions.length>0&&row.questions.every(turn=>turn.input_text.length>0&&turn.input_text.length<=4000));
  const prior=eligible.sort((a,b)=>priorRank(a).localeCompare(priorRank(b))).slice(0,32);
  if(eligible.length!==500||ids(prior.slice(0,16))!==previous[0]||ids(prior.slice(16,32))!==previous[1])
    throw Error('The previously published CoQA diagnostic groups do not match');
  const seenIds=new Set(prior.map(row=>row.id)),seenGroups=new Set(prior.map(group)),chosen=[];
  for(const row of eligible.sort((a,b)=>shadowRank(a).localeCompare(shadowRank(b)))){
    const storyGroup=group(row);
    if(seenIds.has(row.id)||seenGroups.has(storyGroup))continue;
    seenGroups.add(storyGroup);seenIds.add(row.id);chosen.push(row);
    if(chosen.length===24)break;
  }
  if(chosen.length!==24)throw Error('The frozen cohort is incomplete');
  const fingerprints={idsSha256:ids(chosen),groupsSha256:sha(chosen.map(group).join('\n')),
    conversations:chosen.length,turns:chosen.reduce((sum,row)=>sum+row.questions.length,0),
    types:Object.fromEntries([...new Set(chosen.map(row=>row.source))].map(source=>[
      source,chosen.filter(row=>row.source===source).length,
    ]))};
  return {chosen,fingerprints};
}

function hostEvidence(event, trace, story, sourceId) {
  const final=Array.isArray(trace)?trace.at(-1):undefined;
  const obs=final?.observation;
  const span=citation=>citation?.id===sourceId&&citation.sourceType==='user'&&citation.text===story&&
    Number.isInteger(citation.start)&&Number.isInteger(citation.end)&&citation.start>=0&&
    citation.end>citation.start&&story.slice(citation.start,citation.end)===event?.answer;
  const verified=final?.status==='solved'&&obs?.tool==='knowledge.verify-passage-answer'&&obs.complete===true&&
    obs.epistemic==='observed'&&obs.value?.answer===event?.answer&&obs.value?.citations?.some(span)&&event?.sources?.some(span);
  return {verified:Boolean(verified),state:final?.status??trace?.status??(event?.failed?'error':'no-tool-trace'),
    failed:Boolean(event?.failed)};
}

async function work(){
  globalThis.fetch=async()=>{throw Error('The host may only use pinned local assets in this replay');};
  const {createNodePipeline}=await import(pathToFileURL(resolve(workerData.host,'scripts/node-pipeline.mjs')));
  const model=await loadConversationReaderZip(await readFile(modelUrl)), resources={readers:new Map()};
  try{
    for(const item of workerData.items){
      const readingSource=createReadingSource(),source=await readingSource.set(item.story);
      const reader=createConversationReader({readingSource,model});
      const session=createNodePipeline({resources,readingText:item.story});
      try{
        for(const [index,text] of item.questions.entries()){
          const turn=index+1;
          let event,trace;
          await session.handleTurn({id:turn,text,reader:'brainvss',spell:true}, message=>{
            if(message.stage===3)trace=JSON.parse(message.detail);
            if(typeof message.answer==='string')event=message;
          });
          const before=event?.answer??'';
          const host=hostEvidence(event,trace,item.story,source.id);
          const start=performance.now();
          const proposal=reader.answer({text,sourceId:source.id,turn});
          const pilotMs=performance.now()-start;
          const evidence=proposal.evidence[0];
          const cited=(proposal.answer==='yes'||proposal.answer==='no')&&evidence?.sourceId===source.id&&
            evidence.start>=0&&evidence.end>evidence.start&&item.story.slice(evidence.start,evidence.end)===evidence.text;
          const changed=cited&&host.state!=='solved'&&!host.verified;
          const after=changed?(proposal.answer==='yes'?'Yes.':'No.'):before;
          if(!changed)reader.reset();
          parentPort.postMessage({sample:item.sample,turn,before,after,host,changed,pilotMs,
            parsed:Boolean(parsePolar(text)),polar:polar.test(text.trim()),pilotCited:Boolean(cited),pilotReason:proposal.reason});
        }
      }finally{await session.close();}
    }
  }finally{
    await resources.passageQA?.close();
    await resources.spellChecker?.close();
    await resources.factualStore?.close?.();
    for(const resource of resources.readers.values())await resource.close();
  }
}

function references(row, turn){
  return [row.answers,...Object.values(row.additional_answers)].map(group=>{
    const answer=group[turn-1];
    if(answer?.turn_id!==turn||typeof answer.input_text!=='string')throw Error('Unexpected reference order');
    return answer.input_text;
  });
}
const frozenCohort=Object.freeze({
  idsSha256:'288d3ed5a1d2e7ca054d8a57b8ac8da3315d41e71fc342fe2e4180f3ad0e490f',
  groupsSha256:'7bc722ac9aa9caa1a4d41177c0c23f7ef06acf801c76051efa1dcb27a94cfaae',turns:361,
});

async function main(){
  const {values}=parseArgs({options:{
    host:{type:'string'},source:{type:'string'},jobs:{type:'string'},output:{type:'string'},fingerprints:{type:'boolean'},
  }});
  if(!values.source)throw Error('Supply the pinned CoQA development file using --source');
  const bytes=await readFile(values.source);
  if(sha(bytes)!==datasetSha256)throw Error('CoQA development checksum mismatch');
  const {chosen,fingerprints}=selectCoqa(JSON.parse(bytes).data);
  if(values.fingerprints){console.log(JSON.stringify(fingerprints,null,2));return;}
  if(fingerprints.idsSha256!==frozenCohort.idsSha256||fingerprints.groupsSha256!==frozenCohort.groupsSha256||
      fingerprints.turns!==frozenCohort.turns)throw Error('Frozen cohort mismatch');
  if(!values.host)throw Error('Supply the clean, detached workbench checkout using --host');
  const host=resolve(values.host),git=args=>execFileSync('git',['-C',host,...args],{encoding:'utf8'}).trim();
  if(git(['rev-parse','HEAD'])!==release||git(['status','--porcelain','--','docs','scripts/node-pipeline.mjs']))
    throw Error('Expected the clean pinned workbench release');
  if(sha(await readFile(modelUrl))!==modelSha256)throw Error('Expected the frozen model archive');
  const jobs=Number(values.jobs??6);
  if(!Number.isSafeInteger(jobs)||jobs<1||jobs>8)throw Error('Expected 1–8 workers');
  const {score,normalize}=await import(pathToFileURL(resolve(host,'benchmarks/coqa/score.mjs')));
  const items=chosen.map((row,sample)=>({sample,story:row.story,questions:row.questions.map((turn,index)=>{
    if(turn.turn_id!==index+1)throw Error('Unexpected question order');
    return turn.input_text;
  })}));
  const results=new Map(),start=performance.now();
  await Promise.all(Array.from({length:jobs},(_,job)=>new Promise((ok,fail)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{host,items:items.filter((_,i)=>i%jobs===job)}});
    worker.on('message',row=>{
      try{
        const key=row.sample+'/'+row.turn;
        if(results.has(key)||!chosen[row.sample]?.questions[row.turn-1])throw Error('Invalid or duplicate benchmark turn');
        const gold=references(chosen[row.sample],row.turn);
        const {before:beforeText,after:afterText,...publicMetrics}=row;
        const before=score(beforeText,gold),after=score(afterText,gold),primary=normalize(gold[0]);
        results.set(key,{...publicMetrics,before,after,yesNo:primary==='yes'||primary==='no',
          unknown:primary==='unknown',matchedReference:gold.some(alias=>normalize(alias)===normalize(afterText))});
      }catch(error){fail(error);}
    });
    worker.on('error',fail);
    worker.on('exit',code=>code===0?ok():fail(Error('Workbench worker failed with code '+code)));
  })));
  if(results.size!==fingerprints.turns)throw Error('The benchmark replay is incomplete');
  const rows=[...results.values()];
  function aggregate(subset){
    const count=subset.length,sum=predicate=>subset.filter(predicate).length;
    const mean=extract=>count?subset.reduce((value,row)=>value+extract(row),0)/count:null;
    const overrides=subset.filter(row=>row.changed);
    return {count,before:{em:mean(row=>100*row.before.em),f1:mean(row=>100*row.before.f1)},
      after:{em:mean(row=>100*row.after.em),f1:mean(row=>100*row.after.f1)},verifiedHost:sum(row=>row.host.verified),
      verifiedOrCitedAfter:sum(row=>row.host.verified||row.changed),underlyingErrors:sum(row=>row.host.failed),
      unresolvedBefore:sum(row=>row.host.state!=='solved'),unresolvedAfter:sum(row=>row.host.state!=='solved'&&!row.changed),
      pilotInScope:sum(row=>row.parsed),pilotCited:sum(row=>row.pilotCited),overrides:overrides.length,
      referenceMatchingOverrides:overrides.filter(row=>row.matchedReference).length,
      incorrectOverrides:overrides.filter(row=>!row.matchedReference).length,
      f1Improved:sum(row=>row.after.f1>row.before.f1+1e-12),f1Regressed:sum(row=>row.before.f1>row.after.f1+1e-12),
      pilotReason:Object.fromEntries([...new Set(subset.map(row=>row.pilotReason))].map(reason=>[reason,sum(row=>row.pilotReason===reason)])),
      meanPilotMs:mean(row=>row.pilotMs),
    };
  }
  const summary={release,datasetSha256,modelSha256,fingerprints,jobs,node:process.version,
    hostManifestSha256:sha(await readFile(resolve(host,'docs/build/manifest.mjs'))),
    elapsedSeconds:(performance.now()-start)/1000,
    all:aggregate(rows),later:aggregate(rows.filter(row=>row.turn>1)),polar:aggregate(rows.filter(row=>row.polar)),
    goldYesNo:aggregate(rows.filter(row=>row.yesNo)),goldUnknown:aggregate(rows.filter(row=>row.unknown))};
  const report=JSON.stringify(summary,null,2)+'\n';
  if(values.output)await writeFile(values.output,report);
  process.stdout.write(report);
}

if(isMainThread)await main();
else await work();
