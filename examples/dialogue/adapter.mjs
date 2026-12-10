import {makeNativeObservation} from '../../lib/native-facts.mjs';

/** Small deterministic document-store fixture; the words/count and render functions are real computations. */
export function createDialogueFixture(catalog,{lookupFiles=[{path:'archive.txt',label:'archive',content:'the external source contains five words'}]}={}){
 const calls=[],copies=[];
 return {calls,copies,invoke:async({tool,args,operation})=>{
  calls.push({tool:tool.name,args:structuredClone(args),operation});let facts;
  if(tool.name==='file.lookup'){
   const file=lookupFiles.find(f=>f.label===args.label);if(!file)throw Error('Unknown document label '+args.label);
   facts=[{concept:'file',...file}];
  }else if(tool.name==='words.count')facts=[{concept:'word-count',path:args.path,total:args.content.trim()?args.content.trim().split(/\s+/u).length:0}];
  else if(tool.name==='answer.count')facts=[{concept:'count-report',path:args.path,total:args.total,text:args.path+' contains '+args.total+' words.'}];
  else if(tool.name==='file.copy'){
   copies.push({source:args.source,target:args.target,content:args.content});
   facts=[{concept:'copied',sourcePath:args.source,targetPath:args.target},{concept:'file',path:args.target,label:args.label,content:args.content}];
  }else if(tool.name==='number.double')facts=[{concept:'double-result',input:args.value,total:args.value*2}];
  else throw Error('Unregistered fixture tool '+tool.name);
  return makeNativeObservation({operation,tool:tool.name,outcome:'ok',facts,catalog});
 }};
}
