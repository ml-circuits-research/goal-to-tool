import {readFile,mkdir,writeFile,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {runAgent} from '../../src/engine.mjs';
import {makeObservation} from '../../src/observations.mjs';
import {isData} from '../../src/terms.mjs';
import {validateProgress} from '../../src/progress.mjs';

export async function runStructuredExample({invalid=false}={}){
 const catalogText=await readFile(new URL('./catalog.sop',import.meta.url),'utf8');
 const requestText=await readFile(new URL(invalid?'./request-invalid.sop':'./request.sop',import.meta.url),'utf8');
 const effects=[],received=[];
 const adapters={
  'settings.validate':({args})=>{
   const canonical={...args.input,modules:[...new Set(args.input.modules)].sort()};
   return [{concept:'settings-validated',theme:args.input,property:canonical}];
  },
  'settings.apply':({args})=>{
   effects.push(structuredClone(args.settings));
   return [{concept:'settings-applied',theme:args.original,property:args.settings}];
  },
 };
 const run=await runAgent({catalogText,requestText,executionId:invalid?'structured_invalid':'structured_valid',invoke:({tool,args,operation})=>{
  if(Object.values(args).some(isData))throw Error('The adapter must receive native application records');
  received.push({handler:tool.handler,args:structuredClone(args)});
  return makeObservation({operation,tool:tool.name,outcome:'ok',facts:adapters[tool.handler]({args})});
 }});
 return {run,effects,received};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=await runStructuredExample({invalid:process.argv.includes('--invalid')});
 if(process.argv.includes('--write')){
  const folder=new URL(process.argv.includes('--invalid')?'./results-invalid/':'./results/',import.meta.url);await rm(folder,{recursive:true,force:true});await mkdir(folder,{recursive:true});
  await writeFile(new URL('report.sop',folder),result.run.reportText);
  await writeFile(new URL('trace.sop',folder),result.run.traceText);
  const errors=validateProgress(result.run.progressText);if(errors.length)throw Error(errors.join('; '));await writeFile(new URL('progress.sop',folder),result.run.progressText);
  await writeFile(new URL('final-state.sop',folder),result.run.stateText);
  for(const [index,plan]of result.run.plans.entries())await writeFile(new URL('plan-'+(index+1)+'.sop',folder),plan.text);
  for(const [index,observation]of result.run.observations.entries())await writeFile(new URL('observation-'+(index+1)+'.sop',folder),observation.text);
 }
 process.stdout.write(result.run.reportText);
}
