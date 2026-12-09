/** Reproducible consistency checks for the delivered source, schemas and evidence. */
import assert from 'node:assert/strict';
import {readFile,readdir,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,relative,dirname,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {catalogSchemas,schemasText} from '../src/contracts.mjs';
import {runtimeSchemas} from '../src/calls.mjs';
import {fixtureSchemas,caseSchemas} from '../src/simulation.mjs';
import {workspaceFixtureSchemas,workspaceCaseSchemas} from '../src/workspace-simulation.mjs';
import {runSchemas} from '../src/reporting.mjs';
import {progressSchemas,validateProgress} from '../src/progress.mjs';
import {checkpointSchemas} from '../src/checkpoint.mjs';
import {storeSchemas} from '../src/fact-store.mjs';
import {deploymentFixtureSchemas,deploymentCaseSchemas} from '../src/deployment-simulation.mjs';
import {knowledgeEventSchemas,knowledgeCaseSchemas} from '../src/knowledge-simulation.mjs';
import {controlSchemas,controlDefinitions} from '../src/controls.mjs';
import {parseSop,validateWires} from '../src/sop.mjs';
import {SEMANTIC_GOAL_UPSTREAM} from '../src/semantic-goal.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
async function filesIn(directory){const files=[];for(const item of await readdir(directory,{withFileTypes:true})){const path=resolve(directory,item.name);if(item.isDirectory())files.push(...await filesIn(path));else if(item.isFile())files.push(path);}return files;}
const files=await filesIn(root),profiles=[
 ['tools',catalogSchemas],['runtime',runtimeSchemas],['simulation',{...fixtureSchemas,...caseSchemas}],
 ['workspace-simulation',{...workspaceFixtureSchemas,...workspaceCaseSchemas}],['runs',runSchemas],['progress',progressSchemas],
 ['checkpoint',checkpointSchemas],['store',storeSchemas],['deployment-simulation',{...deploymentFixtureSchemas,...deploymentCaseSchemas}],
 ['knowledge-simulation',{...knowledgeEventSchemas,...knowledgeCaseSchemas}],['controls',controlSchemas],
];
for(const [name,schema]of profiles){const text=await readFile(resolve(root,'schemas',name+'.sop'),'utf8');assert.deepEqual(parseSop(text).wires,parseSop(schemasText(schema,name.replaceAll('-','_')+'_schema_')).wires,'Generated schema differs: '+name);}
const upstream=await readFile(resolve(root,'schemas/semantic-goal.sop'));assert.equal(createHash('sha256').update(upstream).digest('hex'),SEMANTIC_GOAL_UPSTREAM.schemaSha256);
const registry=parseSop(await readFile(resolve(root,'catalog/control-options.sop'),'utf8')).wires;assert.deepEqual(validateWires(registry,controlSchemas),[]);
assert.deepEqual(registry.filter(w=>w.type==='control.option').map(w=>w.concept+'.'+w.property),controlDefinitions.map(w=>w.concept+'.'+w.property));
let links=0,progress=0,sop=0,documents=0;
for(const path of files){
 const name=relative(root,path);assert.ok(!/\.(?:json|jsonl|json5)$/i.test(name),'Unexpected public JSON file: '+name);
 if(name.endsWith('.md')){
  documents++;assert.ok(name.startsWith('docs/'),'Documentation outside docs: '+name);
  const text=await readFile(path,'utf8');
  for(const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){
   const target=match[1].split(/\s+"/)[0].split('#')[0];if(!target||/^[a-z]+:/i.test(target))continue;
   await access(resolve(dirname(path),decodeURIComponent(target)));links++;
  }
 }
 if(name.endsWith('.sop')&&name!=='schemas/semantic-goal.sop'){
  const text=await readFile(path,'utf8');parseSop(text);sop++;
  if(basename(path)==='progress.sop'&&!name.startsWith('schemas/')){assert.deepEqual(validateProgress(text),[],name);progress++;}
 }
}
console.log('Verified '+profiles.length+' generated schema profiles, '+controlDefinitions.length+' controls, '+sop+' SOP files, '+progress+' progress circuits, '+documents+' documents and '+links+' local links.');
console.log('Upstream semantic-goal schema hash unchanged; no public JSON files or documentation outside docs.');
