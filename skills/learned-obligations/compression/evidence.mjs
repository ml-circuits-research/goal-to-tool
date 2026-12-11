import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {loadCatalog} from '../../../lib/contracts.mjs';
import {parseObservation} from '../../../lib/observations.mjs';
import {parseSop,serializeCircuit,validateWires} from '../../../lib/sop.mjs';
import {install,worldFor} from '../world.mjs';
import {sha256} from '../freeze.mjs';
import {archiveSha256,frozenCases,frozenSha256,protocol,selectedSha256} from './freeze.mjs';

const fields={
    case_id:'string',arm:'string',arm_position:'number',verdict:'string',native_status:'string',
    expected:'string',value:'string',compile_us:'number',runtime_us:'number',expansions:'number',calls:'number',
    pending:'string',applications:'string',goal_proof:'string',terminal_fact:'string',
    chosen_proofs:'string',observations:'string',projection_sha_digest:'string'
};
const budgetFields={case_id:'string',calls:'number',cost:'number',planner_invocations:'number',
    max_invocation_expansions:'number',total_expansions:'number'};
export const evidenceSchema=Object.fromEntries(Object.entries({outcome:fields,budget:budgetFields}).map(([name,shape])=>
    ['compression.'+name,{open:false,fields:Object.fromEntries(Object.entries(shape).map(([key,type])=>
        [key,{type,required:true}]))}]));
export const coreSchemaText=[
    '@compression core.module name=compression version=1 exports=outcome exports=budget',
    ...Object.entries({outcome:fields,budget:budgetFields}).flatMap(([name,shape])=>[
        '@compression.'+name+' core.type of=compression.'+name+' closed=true',
        ...Object.entries(shape).map(([key,type])=>'@compression.'+name+'.'+key+' core.slot of=compression.'+
            name+' key='+key+' kind='+(type==='number'?'integer':type)+' present=true')
    ])
].join('\n')+'\n';

export function selectedProof(plan){
    const compiled=parseSop(plan.text).wires;
    const header=compiled.find(row=>row.type==='agent.plan');
    const call=compiled.find(row=>row.type==='agent.call'&&row.selected);
    const prefix='p'+header.revision+'_';
    if(!call?.id.$ref.startsWith(prefix))throw Error('Native plan omitted selected call identity');
    const proofId=call.id.$ref.slice(prefix.length);
    const selected=[];
    function visit(node){
        if(!node)return;
        if(node.kind==='tool'&&node.call===proofId)selected.push(node);
        else for(const child of node.children??[])visit(child);
    }
    visit(plan.proof);
    if(!selected.length)throw Error('Selected tool missing from native proof');
    return {iteration:plan.iteration,operation:call.operation,selected};
}

export function scopedObservations(response,catalog){
    return (response?.observations??[]).map(observation=>{
        const {outcome,facts}=parseObservation(observation.text,{...observation,catalog});
        return {operation:observation.operation,tool:observation.tool,outcome,
            receiptSha256:sha256(observation.text),facts:facts.filter(fact=>fact.concept!=='cognition-result')};
    });
}

export function exportRows(cases){
    const frozen=frozenCases();
    if(cases.length!==frozen.length)throw Error('Incomplete evidence cohort');
    const rows=cases.flatMap((row,index)=>{
        const input=frozen[index];
        for(const key of Object.keys(input))if(row[key]!==input[key])throw Error('Evidence case differs from freeze');
        const catalog=loadCatalog(install(worldFor(input.seed,input.variant)).fixed);
        return protocol.arms.map(name=>{
            const {projection,response,compileMs,verdict,error}=row.arms[name];
            const json=value=>JSON.stringify(value??null);
            return {id:{$ref:'case'+index+'_'+name},type:'compression.outcome',case_id:'case'+index,arm:name,
                arm_position:row.order.indexOf(name),verdict,native_status:response?.status??error??'not-submitted',
                expected:row.expected,value:json(response?.value),compile_us:Math.round(compileMs*1000),
                runtime_us:Math.round((response?.elapsedMs??0)*1000),expansions:response?.expansions??0,
                calls:response?.calls.length??0,pending:json(projection.pending),
                applications:json(projection.fired),goal_proof:json(response?.proof),terminal_fact:json(response?.finalFact),
                chosen_proofs:json(response?.plans.map(selectedProof)??[]),
                observations:json(scopedObservations(response,catalog)),
                projection_sha_digest:sha256(projection.catalogExtension??'')};
        });
    });
    const issues=validateWires(rows,evidenceSchema);
    if(issues.length)throw Error(issues[0]);
    return serializeCircuit(rows);
}

export async function exportEvidence(directory,destination){
    const report=JSON.parse(await readFile(join(directory,'report.json'),'utf8'));
    if(report.archiveSha256!==archiveSha256||report.selectedSha256!==selectedSha256||
        report.frozenSha256!==frozenSha256)throw Error('Evidence report does not match frozen run');
    const rows=JSON.parse(await readFile(join(directory,'cases.json'),'utf8'));
    await writeFile(destination,exportRows(rows),{flag:'wx'});
}
