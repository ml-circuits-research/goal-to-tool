import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,readdir,stat,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareIntuitionTraining} from '../scripts/intuition-train.mjs';
import {parseSop,validateWires} from '../src/sop.mjs';
import {FEATURE_NAMES,encodePool,loadModel,rankCandidates,datasetFromSop,datasetToSop,generateProblem,solveCandidates,verifySupport,createEpisodeCollector,loadCollection,prepareTrainingEpisodes,evaluatePromotion,createModelRegistry,createCandidateIndex,modelSchemas,evaluationSchemas,evaluateDataset} from '../src/intuition/index.mjs';
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
const [nn,ll,source]=await Promise.all(['models/intuition-relevance/intuition-relevance-v1.sop','models/intuition-relevance/intuition-linear-v1.sop','data/intuition/problems.sop'].map(read));
const neural=loadModel(nn),linear=loadModel(ll),episodes=datasetFromSop(source),example=episodes.find(e=>e.id==='test_horn_deep_fork_0');

test('trained neural model is finite, complete and portable; malformed model rows reject',()=>{
 assert.equal(neural.inputs,32);assert.equal(neural.hidden.length,24);assert.equal(neural.inputs*24+49,817);assert.ok(neural.metadata.epoch>0);assert.equal(neural.metadata.trainingGroups,360);assert.deepEqual(validateWires(parseSop(nn).wires,modelSchemas),[]);
 assert.throws(()=>loadModel(nn.replace('inputs=32','inputs=31')),/architecture/);assert.throws(()=>loadModel(nn.split('\n').filter(line=>!line.startsWith('@hidden_0 ')).join('\n')),/Incomplete/);assert.throws(()=>loadModel(nn.replace('model=$model','model=$missing')),/owner/);
});

test('feature extraction does not read candidate IDs, labels, proof or split metadata',()=>{
 const before=encodePool(example.goal,example.candidates),changed=example.candidates.map((c,i)=>({...structuredClone(c),id:'new_'+i,label:1,relevance:1,proof:['invented'],roles:{...c.roles,label:1,relevance:1,proof:['invented'],split:'test',family:'answer'}})),after=encodePool(example.goal,changed);
 assert.deepEqual(after,before);assert.equal(before[0].length,FEATURE_NAMES.length);
});

test('entity renaming preserves structural features and label-independent ranking',()=>{
 const mapping=new Map();let n=0;const rename=x=>{if(typeof x==='string'&&x.startsWith('test_horn_deep_fork_0_v')){if(!mapping.has(x))mapping.set(x,'anonymous_'+(++n));return mapping.get(x);}if(Array.isArray(x))return x.map(rename);if(x&&typeof x==='object')return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,rename(v)]));return x;};
 assert.deepEqual(encodePool(rename(example.goal),rename(example.candidates)),encodePool(example.goal,example.candidates));
});

test('train validation and test have separate groups, families and premise identities',()=>{
 assert.deepEqual(['train','validation','test'].map(split=>episodes.filter(e=>e.split===split).length),[360,90,120]);
 const groups=new Set(),ids=new Set(),families=new Map();for(const e of episodes){assert.ok(!groups.has(e.group));groups.add(e.group);if(families.has(e.family))assert.equal(families.get(e.family),e.split);families.set(e.family,e.split);for(const c of e.candidates){assert.ok(!ids.has(c.id));ids.add(c.id);}const supports=e.labels.filter(l=>l.relevance===1).map(l=>l.candidate);assert.equal(verifySupport(e,supports).solved,true);}
 const digest=createHash('sha256').update(datasetToSop(episodes.filter(e=>e.split==='train'))).digest('hex');assert.equal(neural.metadata.trainingDigest,digest);
});

test('neural ranking is an incomplete selection; widening can establish an independently verified goal',()=>{
 const before=structuredClone(example),small=rankCandidates({goal:example.goal,candidates:example.candidates,model:neural,limit:8}),wide=rankCandidates({goal:example.goal,candidates:example.candidates,model:neural,limit:24});
 assert.equal(small.complete,false);assert.equal(small.scope,'supplied-candidate-pool');assert.equal(solveCandidates(example.goal,small.candidates.map(r=>r.candidate)).solved,false);assert.equal(solveCandidates(example.goal,wide.candidates.map(r=>r.candidate)).solved,true);assert.deepEqual(example,before);assert.ok(wide.candidates.every(r=>r.score>=0&&r.score<=1));
});

test('missing premise, negative assertion and unsupported goal roles cannot become proof',()=>{
 const support=example.labels.filter(l=>l.relevance===1).map(l=>l.candidate),missing=example.candidates.filter(c=>c.id!==support[0]);assert.equal(solveCandidates(example.goal,missing).solved,false);
 assert.equal(solveCandidates({concept:'prove',target:'x'},[{id:'negative',concept:'assertion',roles:{atom:'x',polarity:'negative'}}]).solved,false);
 assert.equal(solveCandidates({...example.goal,polarity:'negative'},example.candidates).complete,false);assert.equal(solveCandidates(example.goal,example.candidates,{maxOperations:0}).complete,false);
 assert.throws(()=>solveCandidates({concept:'prove',target:'x'},[{id:'bad',concept:'rule',roles:{head:'x'}}]),/premise/);
});

test('candidate bounds and duplicate IDs reject before scoring',()=>{
 assert.throws(()=>rankCandidates({goal:example.goal,candidates:[example.candidates[0],example.candidates[0]],model:neural}),/unique/);
 assert.throws(()=>rankCandidates({goal:example.goal,candidates:example.candidates,model:neural,limit:-1}),/limit/);
 assert.throws(()=>rankCandidates({goal:example.goal,candidates:Array.from({length:10001},(_,i)=>({id:'c'+i,concept:'x',roles:{}})),model:neural}),/bounded/);
});

test('collector keeps unselected examples unknown and checks support before labels',()=>{
 const c=createEpisodeCollector({sessionId:'conversation_a'});c.begin({...example,id:'recorded',group:undefined});assert.equal(c.episodes[0].group,'conversation_a');c.select('recorded',{candidateIds:[example.candidates[0].id],modelId:neural.id});assert.deepEqual(c.episodes[0].labels,[]);
 const bad=c.resolve('recorded',{supportIds:[],verifier:'test-checker'});assert.equal(bad.verified,false);assert.deepEqual(c.episodes[0].labels,[]);
 const good=c.resolve('recorded',{supportIds:example.labels.filter(l=>l.relevance===1).map(l=>l.candidate),negativeIds:example.labels.filter(l=>l.relevance===0).map(l=>l.candidate),verifier:'finite-positive-horn-v1'});assert.equal(good.verified,true);assert.ok(good.unlabelled>0);assert.ok(c.episodes[0].labels.every(l=>l.relevance===1));assert.throws(()=>c.resolve('recorded',{supportIds:[]}),/resolved/);
 const restored=loadCollection(c.exportText());assert.deepEqual(restored.episodes,c.episodes);assert.deepEqual(restored.events,c.events);
});

test('collector only accepts explicit, independently checked negatives and preserves group splits',()=>{
 const support=example.labels.filter(l=>l.relevance===1).map(l=>l.candidate),negative=example.labels.find(l=>l.relevance===0).candidate;
 const checker=(e,ids,negatives)=>({...verifySupport(e,ids),verifiedNegatives:negatives.filter(id=>id===negative)}),c=createEpisodeCollector({sessionId:'checked_negative',verifySupport:checker});c.begin({...example,id:'ep'});c.resolve('ep',{supportIds:support,negativeIds:[negative],verifier:'test-independent-negative'});
 const frozen=new Map([[example.group,'test']]);const prepared=prepareTrainingEpisodes(c.episodes,{frozenGroups:frozen,verifySupport:checker});assert.equal(prepared.episodes[0].split,'test');assert.equal(prepared.episodes[0].labels.filter(l=>l.relevance===0).length,1);
 assert.throws(()=>prepareTrainingEpisodes(c.episodes,{frozenGroups:frozen}),/negative labels/);
});

test('offline preparation rejects forged or now-unsupported positive labels',()=>{
 const c=createEpisodeCollector({sessionId:'forgery'});c.begin({...example,id:'ep'});c.resolve('ep',{supportIds:example.labels.filter(l=>l.relevance===1).map(l=>l.candidate)});const forged=c.episodes;forged[0].labels.push({candidate:example.labels.find(l=>l.relevance===0).candidate,relevance:1,basis:'invented'});assert.throws(()=>prepareTrainingEpisodes(forged),/valid proof/);
 const broken=c.episodes;broken[0].candidates=broken[0].candidates.filter(x=>x.id!==broken[0].labels[0].candidate);assert.throws(()=>prepareTrainingEpisodes(broken),/Unknown support/);
});

test('collection event budgets reject before mutating a recorded episode',()=>{
 const c=createEpisodeCollector({sessionId:'bounded',maxEvents:1});c.begin({...example,id:'ep'});const before=c.episodes;assert.throws(()=>c.select('ep',{candidateIds:[],modelId:neural.id}),/event budget/);assert.throws(()=>c.resolve('ep',{supportIds:[]}),/event budget/);assert.deepEqual(c.episodes,before);assert.equal(c.events.length,1);assert.throws(()=>createEpisodeCollector({sessionId:'bad',maxEvents:0}),/configuration/);
});

test('a bounded entity index avoids scanning unrelated facts at retrieval time',()=>{
 const extras=Array.from({length:10000},(_,i)=>({id:'unrelated_'+i,concept:'assertion',roles:{atom:'isolated_'+i}})),index=createCandidateIndex([...example.candidates,...extras]);const pool=index.retrieve({goal:example.goal,limit:128,maxExamined:300,hops:4});assert.equal(pool.indexSize,example.candidates.length+extras.length);assert.ok(pool.examined<=300);assert.ok(pool.candidates.every(c=>!c.id.startsWith('unrelated_')));assert.equal(pool.complete,false);
 const capped=index.retrieve({goal:example.goal,limit:3,maxExamined:4,hops:0});assert.ok(capped.candidates.length<=3);assert.ok(capped.examined<=4);assert.equal(capped.truncated,true);
});

test('promotion gate rejects loss of validation recall or proof coverage and rollback restores version',()=>{
 const current={modelId:linear.id,recall:.9,proofCoverage:.8},bad=evaluatePromotion({current,candidate:{modelId:neural.id,samples:100,recall:.8,proofCoverage:.9,falseAccepted:0}});assert.equal(bad.accepted,false);
 const registry=createModelRegistry({models:[neural,linear],activeId:linear.id});assert.throws(()=>registry.activate(neural.id,bad),/not approved/);const good=evaluatePromotion({current,candidate:{modelId:neural.id,samples:100,recall:.91,proofCoverage:.81,falseAccepted:0}});registry.activate(neural.id,good);assert.equal(registry.active.id,neural.id);registry.rollback();assert.equal(registry.active.id,linear.id);
});

test('multiple episodes of one conversation count as one independent promotion group',()=>{
 const metric=evaluateDataset([{...example,id:'turn_1',group:'same_conversation'},{...example,id:'turn_2',group:'same_conversation'}],{neural,linear,ks:[24]}).find(m=>m.family==='all'&&m.method==='neural');assert.equal(metric.problems,2);assert.equal(metric.groups,1);
 const decision=evaluatePromotion({current:{modelId:linear.id,recall:0,proofCoverage:0},candidate:{...metric,modelId:neural.id,samples:metric.groups},minSamples:2});assert.equal(decision.accepted,false);assert.ok(decision.reasons.includes('insufficient-validation-groups'));
});

test('retained evaluation reports include strong structural and trained linear baselines',async()=>{
 const rows=parseSop(await read('models/intuition-relevance/metrics.sop')).wires;assert.deepEqual(validateWires(rows,evaluationSchemas),[]);for(const method of ['lexical','symbolic-local','symbolic-corridor','linear','neural'])assert.ok(rows.some(r=>r.method===method&&r.split==='test'&&r.k===24));
 const comparisons=rows.filter(r=>r.family==='all'&&r.split==='test'&&r.k===24);const neuralMetric=comparisons.find(r=>r.method==='neural'),linearMetric=comparisons.find(r=>r.method==='linear');assert.equal(neuralMetric.solved,linearMetric.solved,'the measured neural model did not beat the linear baseline');assert.ok(neuralMetric.solved>0&&neuralMetric.solved<1);
 const rejection=parseSop(await read('models/intuition-relevance/promotion-v1.sop')).wires[0];assert.equal(rejection.accepted,false,'the poorer validation result must not be silently promoted');
 const negatives=parseSop(await read('models/intuition-relevance/negative-checks.sop')).wires;assert.ok(negatives.every(r=>r.problems===120&&r.falseAccepted===0));
});

test('custom training preparation isolates schemas and data from shipped source artifacts',async()=>{
 const project=fileURLToPath(new URL('../',import.meta.url)),folder=await mkdtemp(join(tmpdir(),'sop-training-isolation-'));
 async function snapshot(){const rows=[];async function walk(directory){for(const entry of await readdir(directory,{withFileTypes:true})){const path=join(directory,entry.name);if(entry.isDirectory())await walk(path);else {const metadata=await stat(path,{bigint:true});rows.push([path,metadata.mtimeNs.toString(),createHash('sha256').update(await readFile(path)).digest('hex')]);}}}await walk(join(project,'data/intuition'));await walk(join(project,'models/intuition-relevance'));return rows.sort((a,b)=>a[0].localeCompare(b[0]));}
 try{const before=await snapshot(),datasetPath=join(folder,'corpus.sop'),modelDirectory=join(folder,'models'),subset=['train','validation','test'].flatMap(split=>episodes.filter(e=>e.split===split).slice(0,2));await writeFile(datasetPath,datasetToSop(subset));const inputBefore=await readFile(datasetPath,'utf8');await prepareIntuitionTraining({datasetPath,modelDirectory,modelVersion:'isolated-v2'});assert.deepEqual(await snapshot(),before);assert.equal(await readFile(datasetPath,'utf8'),inputBefore);assert.match(await readFile(join(modelDirectory,'data-schema.sop'),'utf8'),/intuition.problem/);assert.match(await readFile(join(modelDirectory,'schema.sop'),'utf8'),/intuition.model/);assert.equal(parseSop(await readFile(join(modelDirectory,'groups.sop'),'utf8')).wires.length,6);
 const invalid=join(folder,'invalid.sop');await writeFile(invalid,datasetToSop(subset.filter(e=>e.split==='train')));await assert.rejects(prepareIntuitionTraining({datasetPath:invalid,modelDirectory:join(folder,'rejected'),modelVersion:'rejected-v2'}),/Training and validation/);assert.deepEqual(await snapshot(),before);await assert.rejects(stat(join(folder,'rejected')),error=>error.code==='ENOENT');
 }finally{await rm(folder,{recursive:true,force:true});}
});
