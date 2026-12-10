import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {createLocalTransitionRunner} from './index.mjs';
import {createConversationWorkspace} from '../../tools/default/conversation-workspace.mjs';

const [fixture,out,...readingPaths]=process.argv.slice(2);
if(!fixture||!out||!readingPaths.length)throw Error('Pass fixture, new output, and one or more original-reading JSON files.');
const read=path=>readFile(path,'utf8');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const profile=await read(new URL('./directions.sop',import.meta.url));
const catalog=await read(new URL('./contract.sop',import.meta.url));
const fixtureText=await read(fixture);
const {seed,data}=JSON.parse(fixtureText);
const inputs=await Promise.all(readingPaths.map(read));
const raw=inputs.flatMap(JSON.parse);
const readings=new Map(raw.map(row=>[row.key,row]));
if(raw.length!==data.length||readings.size!==data.length||data.some(row=>!readings.has(row.key)))throw Error('Original reading alignment failure');

const results=[];
for(const row of data){
    const workspace=createConversationWorkspace({tasks:row.tasks});
    const before=workspace.view();
    const run=createLocalTransitionRunner({catalogText:catalog,directionsText:profile,workspace});
    const start=performance.now();
    const result=await run({text:row.text,reading:readings.get(row.key),phase:row.phase});
    const ms=performance.now()-start, after=workspace.view();
    const expectedChanged=row.expectation==='changed';
    const existing=before.tasks.find(task=>task.id===row.target);
    const expected=expectedChanged?{...existing,version:existing.version+1,status:row.to,note:'Explicit local task transition.'}:null;
    const stateOK=expectedChanged ?
        after.revision===before.revision+1&&after.events.length===before.events.length+1&&
        isDeepStrictEqual(after.tasks,before.tasks.map(task=>task.id===row.target?expected:task))&&
        isDeepStrictEqual(after.facts,before.facts)&&isDeepStrictEqual(after.questions,before.questions)&&
        isDeepStrictEqual(after.proposals,before.proposals)
        :isDeepStrictEqual(before,after);
    results.push({key:row.key,text:row.text,target:row.target,action:row.action,expected:row.expectation,status:result.status,
        authorized:result.status!=='unauthorized',applied:result.applied,observedState:after.tasks.find(task=>task.id===row.target)?.status,
        finalVersion:after.tasks.find(task=>task.id===row.target)?.version,ms,stateOK,pass:row.expectation===result.status&&stateOK,
        calls:result.result?.calls?.map(call=>call.tool)??[],engine:result.result?.status});
}
const summary={n:results.length,pass:results.filter(row=>row.pass).length,authorized:results.filter(row=>row.authorized).length,
    applied:results.filter(row=>row.applied).length,unexpectedEffects:results.filter(row=>row.applied&&row.expected!=='changed').length,
    rejectedProtected:results.filter(row=>row.expected==='unauthorized'&&!row.authorized).length,
    mismatchedState:results.filter(row=>!row.stateOK).length};
await writeFile(out,JSON.stringify({seed,fixtureSha256:sha(fixtureText),originalReadingSha256:inputs.map(sha),
    catalogSha256:sha(catalog),directionSha256:sha(profile),summary,results},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(summary));
