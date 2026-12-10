import {readFile,writeFile} from 'node:fs/promises';
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
const [work,demo,jobsArg='5']=process.argv.slice(2);
const jobs=Number(jobsArg);
if(!work||!demo||!Number.isSafeInteger(jobs)||jobs<1||jobs>8)
    throw Error('Usage: node read.mjs WORK_FOLDER PINNED_NLU_DEMO [WORKERS]');
if(isMainThread) {
 const data=JSON.parse(await readFile(join(work,'panel.local.json')));
 const rows=Object.entries(data).flatMap(([section,entries])=>entries.map(row=>({...row,section})));
 const work=Array.from({length:jobs},(_,i)=>new Promise((res,rej)=>{
  const worker=new Worker(new URL(import.meta.url),{workerData:rows.filter((_,j)=>j%jobs===i),argv:[work,demo,jobsArg]});
  worker.once('message',res);worker.once('error',rej);worker.on('exit',code=>{if(code)rej(Error('Reader worker '+code));});
 }));
 const readings=(await Promise.all(work)).flat();
 if(readings.length!==rows.length)throw Error('Incomplete reading capture');
 await writeFile(join(work,'readings.local.json'),JSON.stringify(readings));
 console.log(readings.length);
}else{
 const root=pathToFileURL(resolve(demo)+'/');
 globalThis.fetch=async url=>{
  const file=new URL(String(url));
  if(file.protocol!=='file:'||!file.href.startsWith(root.href))throw Error('Local reader assets only');
  return new Response(await readFile(fileURLToPath(file)));
 };
 const resources={readers:new Map()};
 const {createLanguage}=await import(new URL('docs/language.mjs',root));
 const reader=await createLanguage('rvss',resources), output=[];
 try {
  for(const [i,row] of workerData.entries()){
   const snapshot=await reader.preview(row.question);
   try {output.push({...row,goals:snapshot.goals.map(goal=>goal.sop),unread:snapshot.unread,error:snapshot.error});}
   finally {await snapshot.close();}
   if((i+1)%50===0)console.error('Read',i+1,'of',workerData.length);
  }
 }finally{
  await reader.close();
  await Promise.all([...resources.readers.values()].map(value=>value.close?.()));
 }
 parentPort.postMessage(output);
}
