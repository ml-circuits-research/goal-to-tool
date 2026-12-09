import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {runAgent,runtimeSchemas} from '../src/engine.mjs';
import {createSimulation,caseSchemas,fixtureSchemas} from '../src/simulation.mjs';
import {parseSop,serializeCircuit,validateWires} from '../src/sop.mjs';
import {checkSemanticGoal} from '../src/semantic-goal.mjs';
import {makeObservation} from '../src/observations.mjs';
import {schemasText} from '../src/contracts.mjs';
import {runSchemas,worldCircuit} from '../src/reporting.mjs';
import {validateProgress} from '../src/progress.mjs';

const root=new URL('../',import.meta.url),read=path=>readFile(new URL(path,root),'utf8');
async function save(path,text){const url=new URL(path,root);await mkdir(new URL('.',url),{recursive:true});await writeFile(url,text);}
function assertSop(text,schemas){const errors=validateWires(parseSop(text).wires,schemas);if(errors.length)throw Error(errors.join('; '));}
function assertSemantic(text,mode='circuit'){const result=checkSemanticGoal(text,{mode});if(!result.ok)throw Error(result.findings.map(f=>f.code).join('; '));}
function assertRefs(text){const wires=parseSop(text).wires,ids=new Set(wires.map(w=>w.id.$ref));for(const wire of wires)for(const [key,value]of Object.entries(wire))if(key!=='id')for(const item of Array.isArray(value)?value:[value])if(item?.$ref&&!ids.has(item.$ref))throw Error('Unresolved circuit reference '+item.$ref);}

const catalogText=await read('catalog/tools.sop'),manifest=await read('examples/scenarios.sop');
assertSop(manifest,caseSchemas);
const cases=parseSop(manifest).wires,rows=[],records=[];
for(const scenario of cases){
 if(!/^\d{2}_[a-z0-9_]+$/.test(scenario.folder))throw Error('Invalid local scenario folder');
 const source='examples/'+scenario.folder+'/',destination='runs/'+scenario.folder+'/';
 const [requestText,contextText,stateText,eventsText]=await Promise.all(['request.sop','context.sop','state.sop','events.sop'].map(name=>read(source+name)));
 assertSemantic(requestText);assertSemantic(contextText,'context');
 const simulation=createSimulation({stateText,eventsText}),started=performance.now();
 const result=await runAgent({catalogText,requestText,contextText,invoke:simulation.invoke,executionId:'demo_'+scenario.folder,limits:{maxSteps:scenario.maxSteps}});
 const milliseconds=Math.round((performance.now()-started)*1000)/1000;
 await rm(new URL(destination,root),{recursive:true,force:true});
 assertSop(result.reportText,runtimeSchemas);assertSop(result.traceText,runtimeSchemas);assertSemantic(result.stateText);
 await save(destination+'report.sop',result.reportText);
 await save(destination+'events.sop',result.traceText);
 await save(destination+'beliefs.sop',result.stateText);
 const progressErrors=validateProgress(result.progressText);if(progressErrors.length)throw Error(progressErrors.join('; '));await save(destination+'progress.sop',result.progressText);
 const world=worldCircuit(simulation.snapshot());assertSop(world,fixtureSchemas);await save(destination+'world.sop',world);
 for(const plan of result.plans){
  const name=String(plan.iteration+1).padStart(3,'0');
  assertSop(plan.text,runtimeSchemas);assertRefs(plan.text);
  await save(destination+'iterations/'+name+'.plan.sop',plan.text);
  const call=result.calls.find(c=>c.iteration===plan.iteration),observation=call&&result.observations.find(o=>o.operation===call.operation);
  if(observation){assertSemantic(observation.text);await save(destination+'iterations/'+name+'.observation.sop',observation.text);}
 }
 for(const [index,effect]of simulation.effects.entries()){
  const call=result.calls.find(c=>c.operation===effect.operation);
  const text=makeObservation({operation:effect.operation,tool:call.tool,outcome:'ok',facts:effect.facts});
  assertSemantic(text);await save(destination+'actual-effects/'+String(index+1).padStart(3,'0')+'.sop',text);
 }
 const row={id:{$ref:'result_'+scenario.folder},type:'simulation.result',folder:scenario.folder,title:scenario.title,expected:scenario.expected,status:result.status,statusMatches:result.status===scenario.expected,calls:result.steps,plans:result.plans.length,observations:result.observations.length,mutations:simulation.effects.length,milliseconds};
 rows.push(row);records.push({scenario,result,row,requestText});
 console.log(scenario.folder.padEnd(31),result.status.padEnd(20),String(result.steps).padStart(2)+' calls',row.statusMatches?'OK':'MISMATCH');
}
const summary=serializeCircuit(rows);assertSop(summary,runSchemas);await save('runs/summary.sop',summary);
await save('schemas/runs.sop','# run-report profile 3.0.0\n'+schemasText(runSchemas,'runs_schema_'));

let doc='# Cele 20 de execuții\n\nAcest document este generat de `node scripts/demo.mjs` din execuții reale ale motorului și ale simulatorului. Fișierele virtuale se modifică efectiv în memoria simulatorului. Fiecare apel produce un circuit semantic-goal; traseele nu sunt răspunsuri preînregistrate.\n\n';
doc+='Manifestul [scenariilor](../../examples/scenarios.sop) conține rezultatul așteptat pentru verificare. Câmpul `expected` nu este trimis motorului sau adaptorului. Starea lumii și incidentele sunt accesibile numai simulatorului; motorul primește cererea, contextul și rezultatele apelurilor.\n\n';
doc+='| Caz | Status observat | Apeluri | Modificări efective |\n|---|---|---:|---:|\n';
for(const {scenario,row}of records)doc+='| '+scenario.folder.slice(0,2)+' — '+scenario.title+' | `'+row.status+'` | '+row.calls+' | '+row.mutations+' |\n';
doc+='\nToate cele '+rows.filter(r=>r.statusMatches).length+'/'+rows.length+' statusuri coincid cu rezultatul așteptat. Această comparație nu înlocuiește testele: [testele celor 20 de scenarii](../../tests/scenarios.test.mjs) verifică separat conținutul și versiunea fișierelor, rezultatele calculelor, ordinea modificărilor, absența duplicării și starea cunoașterii.\n\n';
doc+='În [rezumatul SOP](../../runs/summary.sop), `milliseconds` măsoară o singură rulare locală a motorului cu adaptoare în memorie, fără citirea fixturelor și fără scrierea rapoartelor. Nu reprezintă latența unor comenzi sau servicii reale și nici un benchmark de scalabilitate.\n\n';
doc+='## Cum se inspectează un caz\n\n`request.sop` este intrarea semantică; `context.sop` este informația oferită inițial agentului. `state.sop` descrie lumea virtuală inițială, iar `events.sop` injectează incidente la anumite apeluri. În rezultatele generate, `beliefs.sop` reprezintă ceea ce agentul a putut confirma; `world.sop` arată starea efectivă a simulatorului. Ele diferă intenționat în cazul 16, unde scrierea a avut loc, dar dovada s-a pierdut.\n\n';
doc+='Fiecare fișier `iterations/NNN.plan.sop` conține circuitul compilat la acea iterație. Numai apelul cu `selected=true` se execută. Fișierul pereche `NNN.observation.sop` păstrează exact răspunsul primit. În cazul 17 acesta este un task: valid ca fir semantic-goal, dar respins de protocolul de observație. `actual-effects` este jurnalul de verificare al simulatorului; agentul nu îl poate consulta direct.\n\n';
for(const {scenario,result,requestText}of records){
 const example='../../examples/'+scenario.folder+'/',run='../../runs/'+scenario.folder+'/';
 doc+='## '+scenario.folder.slice(0,2)+'. '+scenario.title+'\n\n';
 doc+='```sop\n'+requestText.trim()+'\n```\n\n';
 doc+='**Rezultat:** `'+result.status+'`; '+result.steps+' apeluri. '+(result.detail?'Detaliu raportat: '+result.detail+'. ':'')+'\n\n';
 doc+='**Apeluri efective:** '+(result.calls.length?result.calls.map(c=>'`'+c.tool+'`').join(' → '):'niciun apel')+'.\n\n';
 doc+='[Context inițial]('+example+'context.sop) · [Lume inițială]('+example+'state.sop) · [Incidente]('+example+'events.sop) · [Raport]('+run+'report.sop) · [Jurnal]('+run+'events.sop) · [Obligații și dovezi]('+run+'progress.sop) · [Cunoaștere finală]('+run+'beliefs.sop) · [Lume finală]('+run+'world.sop)\n\n';
 if(result.plans.length){doc+='| Iterație | Apel selectat | Circuit | Observație |\n|---:|---|---|---|\n';for(const p of result.plans){const n=String(p.iteration+1).padStart(3,'0');doc+='| '+(p.iteration+1)+' | `'+p.selected+'` | [SOP]('+run+'iterations/'+n+'.plan.sop) | [semantic-goal]('+run+'iterations/'+n+'.observation.sop) |\n';}doc+='\n';}
}
await save('docs/examples/files.md',doc);
console.log('Artifacts: '+fileURLToPath(new URL('runs/',root)));
if(rows.some(r=>!r.statusMatches))process.exitCode=1;
