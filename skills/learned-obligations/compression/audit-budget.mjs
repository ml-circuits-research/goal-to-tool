import {readFile,writeFile} from 'node:fs/promises';
import {runAgent} from '../../../lib/engine.mjs';
import {serializeCircuit} from '../../../lib/sop.mjs';
import {expected} from '../cases.mjs';
import {sha256} from '../freeze.mjs';
import {expansion,grammar,readLibrary} from '../learn.mjs';
import {install,worldFor} from '../world.mjs';
import {frozenCases,frozenSha256,freezeText,protocol,selectedSha256} from './freeze.mjs';

const [path]=process.argv.slice(2);
if(!path)throw Error('Supply a new SOP budget-audit destination');
const library=await readFile(new URL('./selected.sop',import.meta.url),'utf8');
if(sha256(library)!==selectedSha256||sha256(freezeText())!==frozenSha256)
    throw Error('Budget audit requires the frozen cases and selected fragments');
const rows=[];
for(const [index,{seed,variant,original}] of frozenCases().entries()){
    const world=worldFor(seed,variant),installed=install(world),entries=grammar(installed.fixed);
    const request=expansion(original,world,readLibrary(library,entries),entries);
    const {catalogText,invoke}=installed.extend(request.catalogExtension);
    const run=await runAgent({catalogText,requestText:request.requestText,invoke,limits:protocol.limits,readOnly:true});
    const result=run.facts.find(row=>Object.entries(request.root).every(([key,value])=>row[key]===value));
    if(run.status!=='solved'||request.pending.length||result?.value!==expected(world,'compare'))
        throw Error('Budget replay did not reproduce held-out case '+index);
    const expansions=run.assessments.flatMap(row=>row.search?.expansions===undefined?[]:[row.search.expansions]);
    const max_invocation_expansions=Math.max(...expansions);
    if(max_invocation_expansions>protocol.limits.planner.maxExpansions||
        run.calls.length>protocol.limits.maxSteps||run.spentCost>protocol.limits.maxCost)
        throw Error('Budget replay exceeds a configured cap in case '+index);
    rows.push({id:{$ref:'budget'+index},type:'compression.budget',case_id:'case'+index,
        calls:run.calls.length,cost:run.spentCost,planner_invocations:expansions.length,
        max_invocation_expansions,total_expansions:expansions.reduce((sum,value)=>sum+value,0)});
}
await writeFile(path,serializeCircuit(rows),{flag:'wx'});
console.log('Budget audit of '+rows.length+' selected episodes passed, max expansions per invocation '+
    Math.max(...rows.map(row=>row.max_invocation_expansions))+'.');
