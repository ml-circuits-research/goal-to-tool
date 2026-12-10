/** Execute the complete default catalogue through the public symbolic engine. */
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {defaultTools, buildToolCatalog, registerToolDefinitions, cognitiveRequest, cognitiveResult, workspaceRevisionText, createConversationToolFixture, defaultToolSchemas} from '../src/default-tools/index.mjs';
import {runAgent} from '../src/engine.mjs';
import {prepareCatalog, schemasText} from '../src/contracts.mjs';
import {parseSop, serializeCircuit, validateWires} from '../src/sop.mjs';
import {createValueWriter} from '../src/values.mjs';
import {unboxData} from '../src/terms.mjs';
import {loadModel} from '../src/intuition/index.mjs';
import {createVerifiedFeedbackRecorder} from '../src/intuition-feedback.mjs';

const ref = id => ({$ref:id});
const shape = fields => ({open:false, fields:Object.fromEntries(Object.entries(fields).map(([key,type])=>[key,{type,required:true}]))});
export const defaultDemoSchemas = {
 'default-demo.execution': shape({name:'string',engineStatus:'string',resultStatus:'string',complete:'boolean',passed:'boolean',epistemic:'string',calls:'number',elapsedMs:'number',summary:'string'}),
 'default-demo.call': shape({order:'number',tool:'string',operation:'string',arguments:'ref'}),
 'default-demo.invariant': shape({name:'string',passed:'boolean',detail:'string'}),
};

/** Providers are discovered from declarations, never hard-coded for a fixture. */
export function dependencyOrder(name, definitions = defaultTools) {
 const byName = new Map(definitions.map(def=>[def.name,def])), seen = new Set(), active = new Set(), order = [];
 const visit = current => {
  if(active.has(current))throw Error('Dependency cycle at '+current);
  if(seen.has(current))return;
  const def = byName.get(current);if(!def)throw Error('Unknown tool '+current);
  active.add(current);for(const dep of def.dependencies??[])visit(dep.tool);active.delete(current);seen.add(current);order.push(current);
 };
 visit(name);return order;
}

/** Check provenance of actual bound prerequisites against confirmed observations. */
export function inspectExecution(definition, run, registeredCalls) {
 const issues = [], expectedStatus = definition.sample.expectedStatus??'ok', result = cognitiveResult(run,definition.name);
 const expected = dependencyOrder(definition.name), actual = run.calls.map(call=>call.tool);
 if(run.status!=='solved')issues.push('Engine status is '+run.status+': '+run.detail);
 if(!result)issues.push('No confirmed result for the requested tool');
 else {
  if(result.status!==expectedStatus)issues.push('Result status '+result.status+' differs from '+expectedStatus);
  if(result.complete!==(result.status==='ok'))issues.push('Inconsistent completion flag');
  if(typeof result.summary!=='string'||!result.summary)issues.push('The result has no CNL summary');
  if(!isDeepStrictEqual(result.input,definition.sample.input))issues.push('The result does not describe the original input');
 }
 if(!isDeepStrictEqual(actual,expected))issues.push('Actual calls differ from declared provider order: '+actual.join(', '));
 if(!isDeepStrictEqual(registeredCalls.map(call=>call.tool),actual))issues.push('Native implementation calls differ from engine calls');
 for(const [index,call]of run.calls.entries()) {
  const def=defaultTools.find(item=>item.name===call.tool), input=unboxData(call.args.input);
  if(!isDeepStrictEqual(input,definition.sample.input))issues.push(call.tool+' received altered problem data');
  if(registeredCalls[index]?.operationId!==call.operation)issues.push(call.tool+' lost its operation identity');
  for(const dep of def.dependencies??[]) {
   const provider=cognitiveResult(run,dep.tool), supplied=unboxData(call.args['evidence_'+dep.as]);
   if(!provider||!isDeepStrictEqual(supplied,provider.value))issues.push(call.tool+' did not consume the confirmed value from '+dep.tool);
   if(!dep.allowPartial&&(provider?.status!=='ok'||provider?.complete!==true))issues.push(call.tool+' consumed an incomplete strict prerequisite');
   if(dep.allowPartial&&!['ok','partial'].includes(provider?.status))issues.push(call.tool+' consumed unusable progress');
  }
 }
 return {passed:issues.length===0,issues,expectedStatus,result,expectedCalls:expected};
}

export function actualCallsText(calls) {
 const writer=createValueWriter('call_value'), rows=calls.map((call,index)=>({id:ref('call_'+(index+1)),type:'default-demo.call',order:index+1,tool:call.tool,operation:call.operation,arguments:writer.lower('theme',Object.fromEntries(Object.entries(call.args).map(([key,value])=>[key,unboxData(value)])))}));
 return serializeCircuit([...rows,...writer.wires]);
}

export async function runDefaultToolsDemo({outputDirectory=null,onCase}={}) {
 const compiled=buildToolCatalog(defaultTools), preparedCatalog=prepareCatalog(compiled.catalogText), context={};
 const registered=registerToolDefinitions(defaultTools,{compiled,context});
 const intuitionModel=loadModel(await readFile(new URL('../models/intuition-relevance/intuition-relevance-v1.sop',import.meta.url),'utf8'));
 const save=async(path,text)=>{if(!outputDirectory)return;const target=resolve(outputDirectory,path);await mkdir(resolve(target,'..'),{recursive:true});await writeFile(target,text);};
 const manifest=parseSop(compiled.manifestText).wires, manifestErrors=validateWires(manifest,defaultToolSchemas);
 const invariants=[
  {name:'exactly-100-unique-capabilities',passed:defaultTools.length===100&&new Set(defaultTools.map(def=>def.name)).size===100&&manifest.filter(w=>w.type==='default.capability').length===100,detail:'The complete catalogue is used for every request.'},
  {name:'manifest-schema',passed:manifestErrors.length===0,detail:manifestErrors.join('; ')||'All manifest wires satisfy the declared schemas.'},
  {name:'all-bindings-ready',passed:registered.inspection.status==='ready'&&registered.inspection.ready===100&&registered.inspection.issues.length===0,detail:registered.inspection.text.trim()},
 ];
 const cases=[];
 for(const [index,definition]of defaultTools.entries()) {
  const fixture=createConversationToolFixture(definition.name), feedbackRecorder=createVerifiedFeedbackRecorder({sessionId:'default_'+index});
  for(const key of Object.keys(context))delete context[key];
  Object.assign(context,fixture.context,{intuitionModel,feedbackRecorder});
  const before=registered.calls.length, requestText=cognitiveRequest(definition.name,definition.sample.input), domainContextText=compiled.knowledgeText+workspaceRevisionText(fixture.workspace);
  const started=performance.now();
  const run=await runAgent({catalogText:compiled.catalogText,preparedCatalog,requestText,domainContextText,invoke:registered.invoke,executionId:'default_'+String(index+1).padStart(3,'0')+'_'+definition.name.replaceAll(/[.-]/g,'_')});
  const elapsedMs=performance.now()-started, registeredCalls=registered.calls.slice(before), checked=inspectExecution(definition,run,registeredCalls);
  const folder=String(index+1).padStart(3,'0')+'-'+definition.name;
  const item={name:definition.name,definition,run,registeredCalls,requestText,domainContextText,elapsedMs,folder,...checked};cases.push(item);
  await save(folder+'/request.sop',requestText);
  await save(folder+'/report.sop',run.reportText);
  await save(folder+'/calls.sop',actualCallsText(run.calls));
  await save(folder+'/progress.sop',run.progressText);
  await save(folder+'/trace.sop',run.traceText);
  await save(folder+'/diagnosis.sop',run.diagnosticText);
  for(const [at,plan]of run.plans.entries())await save(folder+'/plans/'+String(at+1).padStart(2,'0')+'.sop',plan.text);
  for(const [at,observation]of run.observations.entries())await save(folder+'/observations/'+String(at+1).padStart(2,'0')+'.sop',observation.text);
  if(definition.name==='intuition.feedback-record')await save(folder+'/feedback.sop',feedbackRecorder.exportText());
  if(onCase)await onCase(item);
 }
 const passed=cases.filter(item=>item.passed).length, failed=cases.length-passed, calls=cases.reduce((sum,item)=>sum+item.run.calls.length,0);
 const summaryRows=[{id:ref('summary'),type:'default.summary',tools:cases.length,passed,failed,calls}];
 const verificationRows=[...invariants.map((item,index)=>({id:ref('invariant_'+index),type:'default-demo.invariant',...item})),...cases.flatMap((item,index)=>[
  {id:ref('verification_'+index),type:'default.verification',name:item.name,status:item.result?.status??'missing',calls:item.run.calls.length,expected:item.expectedStatus,detail:item.issues.join('; ')||'The engine established the requested result and bound all declared prerequisites to confirmed outputs.'},
  {id:ref('execution_'+index),type:'default-demo.execution',name:item.name,engineStatus:item.run.status,resultStatus:item.result?.status??'missing',complete:item.result?.complete===true,passed:item.passed,epistemic:item.result?.epistemic??'missing',calls:item.run.calls.length,elapsedMs:item.elapsedMs,summary:item.result?.summary??item.run.detail},
 ])];
 const reportSchemas={...defaultToolSchemas,...defaultDemoSchemas}, reportErrors=validateWires([...summaryRows,...verificationRows],reportSchemas);
 if(reportErrors.length)throw Error('Invalid demo report: '+reportErrors.join('; '));
 const summaryText=serializeCircuit(summaryRows),verificationText=serializeCircuit(verificationRows),schemaText=schemasText(reportSchemas,'default_demo_schema_');
 await save('summary.sop',summaryText);await save('verification.sop',verificationText);await save('schema.sop',schemaText);await save('binding-inspection.sop',registered.inspection.text);
 return {cases,invariants,summaryText,verificationText,schemaText,compiled,inspection:registered.inspection,passed,failed,calls};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 const result=await runDefaultToolsDemo({outputDirectory:process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../runs/default-tools/',import.meta.url))});
 process.stdout.write(result.summaryText);
 for(const item of result.cases.filter(item=>!item.passed))process.stderr.write(item.name+': '+item.issues.join('; ')+'\n');
 if(result.failed||result.invariants.some(item=>!item.passed))process.exitCode=1;
}
