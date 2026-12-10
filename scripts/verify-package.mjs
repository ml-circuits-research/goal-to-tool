/** Reproducible consistency checks for the delivered source, schemas and evidence. */
import assert from 'node:assert/strict';
import {readFile,readdir,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,relative,dirname,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {skillSchemas} from '../tools/skill-grounder.mjs';
import {nativeSchemas} from '../lib/native-facts.mjs';
import {catalogSchemas,schemasText} from '../lib/contracts.mjs';
import {runtimeSchemas} from '../lib/calls.mjs';
import {fixtureSchemas,caseSchemas} from '../lib/simulation.mjs';
import {workspaceFixtureSchemas,workspaceCaseSchemas} from '../lib/workspace-simulation.mjs';
import {runSchemas} from '../lib/reporting.mjs';
import {progressSchemas,validateProgress} from '../lib/progress.mjs';
import {checkpointSchemas} from '../lib/checkpoint.mjs';
import {storeSchemas} from '../knowledge/fact-store.mjs';
import {deploymentFixtureSchemas,deploymentCaseSchemas} from '../lib/deployment-simulation.mjs';
import {knowledgeEventSchemas,knowledgeCaseSchemas} from '../knowledge/knowledge-simulation.mjs';
import {controlSchemas,controlDefinitions,durationUnits} from '../lib/controls.mjs';
import {parseSop,validateWires} from '../lib/sop.mjs';
import {SEMANTIC_GOAL_UPSTREAM} from '../lib/semantic-goal.mjs';
import {packageSchemas,knowledgeReportSchemas} from '../knowledge/knowledge-package.mjs';
import {knowledgeDemoSchemas} from './knowledge-demo.mjs';
import {bindingSchemas} from '../tools/tool-bindings.mjs';
import {interpretationSchemas,interpretationReportSchemas} from '../lib/interpretation.mjs';
import {dialogueSchemas} from '../lib/dialogue.mjs';
import {diagnosticSchemas,validateDiagnostics} from '../lib/diagnostics.mjs';
import {latencySchemas} from './benchmark-v6.mjs';
import {availabilityReportSchemas} from './availability-demo.mjs';
import {defaultToolSchemas} from '../tools/default/catalog.mjs';
import {conversationWorkspaceSchemas} from '../tools/default/conversation-workspace.mjs';
import {thinkingSessionSchemas} from '../lib/thinking-session.mjs';
import {feedbackSchemas} from '../lib/intuition-feedback.mjs';
import {modelSchemas,datasetSchemas,collectionSchemas,evaluationSchemas} from '../lib/intuition/index.mjs';
import {defaultDemoSchemas} from './default-tools-demo.mjs';
import {v7BenchmarkSchemas} from './benchmark-v7.mjs';
import {chatFluencySchemas} from './chat-fluency-demo.mjs';
import {loadModel,datasetFromSop,loadCollection} from '../lib/intuition/index.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
async function filesIn(directory){const files=[];for(const item of await readdir(directory,{withFileTypes:true})){const path=resolve(directory,item.name);if(item.isDirectory())files.push(...await filesIn(path));else if(item.isFile())files.push(path);}return files;}
const files=(await Promise.all(['browser','catalog','data','docs','examples','knowledge','lib','models','runs','schemas','scripts','skills','tests','tools'].map(directory=>filesIn(resolve(root,directory))))).flat(),profiles=[
 ['native',nativeSchemas],['tools',catalogSchemas],['runtime',runtimeSchemas],['simulation',{...fixtureSchemas,...caseSchemas}],
 ['workspace-simulation',{...workspaceFixtureSchemas,...workspaceCaseSchemas}],['runs',runSchemas],['progress',progressSchemas],
 ['checkpoint',checkpointSchemas],['store',storeSchemas],['deployment-simulation',{...deploymentFixtureSchemas,...deploymentCaseSchemas}],
 ['knowledge-simulation',{...knowledgeEventSchemas,...knowledgeCaseSchemas}],['controls',controlSchemas],
 ['knowledge-package',packageSchemas],['knowledge-reports',knowledgeReportSchemas],
 ['knowledge-demo',knowledgeDemoSchemas],
 ['bindings',bindingSchemas],['interpretation',interpretationSchemas],['interpretation-reports',interpretationReportSchemas],
 ['dialogue',dialogueSchemas],['diagnostics',diagnosticSchemas],
 ['default-tools',defaultToolSchemas],['conversation-workspace',conversationWorkspaceSchemas],['thinking-session',thinkingSessionSchemas],['intuition-feedback',feedbackSchemas],
 ['intuition-model',modelSchemas],['intuition-data',datasetSchemas],['intuition-collection',collectionSchemas],['intuition-evaluation',evaluationSchemas],
];
for(const [name,schema]of profiles){const text=await readFile(resolve(root,'schemas',name+'.sop'),'utf8');assert.deepEqual(parseSop(text).wires,parseSop(schemasText(schema,name.replaceAll('-','_')+'_schema_')).wires,'Generated schema differs: '+name);}
for(const [path,schema,prefix]of [['runs/review-v6/latency-schema.sop',latencySchemas,'latency_schema_'],['runs/availability/schema.sop',availabilityReportSchemas,'availability_report_schema_']]){
 assert.deepEqual(parseSop(await readFile(resolve(root,path),'utf8')).wires,parseSop(schemasText(schema,prefix)).wires,'Local report schema differs: '+path);
}
const upstream=await readFile(resolve(root,'schemas/semantic-goal.sop'));assert.equal(createHash('sha256').update(upstream).digest('hex'),SEMANTIC_GOAL_UPSTREAM.schemaSha256);
const registry=parseSop(await readFile(resolve(root,'catalog/control-options.sop'),'utf8')).wires;assert.deepEqual(validateWires(registry,controlSchemas),[]);
assert.deepEqual(registry.filter(w=>w.type==='control.option').map(w=>w.concept+'.'+w.property),controlDefinitions.map(w=>w.concept+'.'+w.property));
for(const option of registry.filter(w=>w.type==='control.option'&&w.kind==='duration'))assert.deepEqual(Object.fromEntries(registry.filter(w=>w.type==='control.unit'&&w.option.$ref===option.id.$ref).map(w=>[w.name,w.factor])),durationUnits);
let links=0,progress=0,sop=0,documents=0,upstreamSchemas=0;
for(const path of files){
 const name=relative(root,path);assert.ok(!/\.(?:json|jsonl|json5)$/i.test(name),'Unexpected public JSON file: '+name);
 if(name.endsWith('.md')){
  documents++;assert.ok((name.startsWith('docs/') || name.startsWith('skills/')),'Documentation outside docs and skills: '+name);
  const text=await readFile(path,'utf8');
  for(const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){
   const target=match[1].split(/\s+"/)[0].split('#')[0];if(!target||/^[a-z]+:/i.test(target))continue;
   await access(resolve(dirname(path),decodeURIComponent(target)));links++;
  }
 }
 if(name.endsWith('.sop')){
  const text=await readFile(path,'utf8');
  // Core schemas allow a slot named type. The executable record dialect reserves it.
  // verify:nlu reads these declarations with the upstream schema compiler.
  if(/^@[\w.-]+\s+core\.module\s/m.test(text)){upstreamSchemas++;continue;}
  const rows=parseSop(text).wires;sop++;
  if(rows.length&&rows.every(row=>Object.hasOwn(knowledgeReportSchemas,row.type)))assert.deepEqual(validateWires(rows,knowledgeReportSchemas),[],name);
  if(rows.length&&rows.every(row=>Object.hasOwn(knowledgeDemoSchemas,row.type)))assert.deepEqual(validateWires(rows,knowledgeDemoSchemas),[],name);
  for(const schema of [skillSchemas,bindingSchemas,interpretationSchemas,interpretationReportSchemas,dialogueSchemas,latencySchemas,availabilityReportSchemas,defaultToolSchemas,conversationWorkspaceSchemas,thinkingSessionSchemas,feedbackSchemas,modelSchemas,datasetSchemas,collectionSchemas,evaluationSchemas,defaultDemoSchemas,v7BenchmarkSchemas,chatFluencySchemas])
   if(rows.length&&rows.every(row=>Object.hasOwn(schema,row.type)))assert.deepEqual(validateWires(rows,schema),[],name);
  if(rows.some(row=>row.type==='intuition.model'))loadModel(text);
  if(rows.some(row=>row.type==='intuition.problem'))datasetFromSop(text);
  if(rows.some(row=>row.type==='intuition.collection'))loadCollection(text);
  if(rows.some(row=>row.type==='diagnostic.summary'))assert.deepEqual(validateDiagnostics(text),[],name);
  if(basename(path)==='progress.sop'&&!name.startsWith('schemas/')){assert.deepEqual(validateProgress(text),[],name);progress++;}
 }
}
console.log('Verified '+profiles.length+' generated schema profiles, '+upstreamSchemas+' upstream schema modules, '+controlDefinitions.length+' controls, '+sop+' SOP files, '+progress+' progress circuits, '+documents+' documents and '+links+' local links.');
console.log('Upstream semantic-goal schema hash unchanged; no public JSON files or documentation outside docs and skills.');
