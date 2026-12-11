import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {createValueWriter,emitSemantic} from '../lib/values.mjs';
import {unboxData} from '../lib/terms.mjs';
import {compileTypedObligationCatalog,createTypedObligationStrategy} from '../skills/typed-obligations/index.mjs';
import {evaluateArchive,fixtureFamily,fixtureQuestion,makeArchive} from '../skills/typed-obligations/fixtures.mjs';

const output=process.argv[2]&&resolve(process.argv[2]);
const sharing=process.argv[3]??'off';
if(!['off','on'].includes(sharing))throw Error('Set grounded fact sharing to off or on');
const load=name=>readFile(new URL('../skills/typed-obligations/'+name+'.sop',import.meta.url),'utf8');
const [vocabularyText,typesText,goalsText]=await Promise.all(['vocabulary','types','goals'].map(load));
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
const ref=$ref=>({$ref});

function valueCircuit(concept,payload){
    const writer=createValueWriter('report_value');
    const theme=writer.write(payload);
    return emitSemantic([{id:ref('report'),type:'semantic-goal.info',concept,theme},...writer.wires]);
}

async function evaluate(size,families,cap,{incomplete=false}={}){
    const started=performance.now();
    const archive=makeArchive(size,{enumerationComplete:!incomplete});
    const strategy=createTypedObligationStrategy({source:archive.source,revision:archive.revision,vocabularyText,typesText,goalsText});
    const original=fixtureQuestion(archive);
    const projected=strategy.project(original);
    assert.equal(projected.pending.length,0);
    const definitions=[...Array.from({length:families},(_,index)=>fixtureFamily(archive,'source'+(index+1))).flat(),...strategy.tools];
    const compiled=compileTypedObligationCatalog(definitions,strategy);
    const session=createThinkingSession({definitions,compiled});
    const contextText='@budget semantic-goal.preference concept="planning" property="max-expansions" theme='+cap+'\n'+
        '@sharing semantic-goal.preference concept="planning" property="grounded-fact-sharing" theme='+JSON.stringify(sharing==='on'?'true':'false')+'\n';
    const response=await session.submit({requestText:projected.requestText,contextText,executionConstraints:{readOnly:true}});
    assert.ok(response.result,response.cnlText);
    const run=response.result;
    const expected=evaluateArchive(archive);
    const verified=run?.facts.find(fact=>fact.concept==='qo-verified-extremum');
    if(response.status==='solved'){
        assert.ok(verified);
        assert.deepEqual({winners:unboxData(verified.winners),bestDate:verified.bestDate,empty:verified.empty},expected);
    }else assert.equal(verified,undefined);
    const expansions=run?.assessments.flatMap(row=>Number.isSafeInteger(row.search?.expansions)?[row.search.expansions]:[])??[];
    assert.ok(expansions.every(count=>count<=cap),JSON.stringify({cap,expansions}));
    const metrics={status:response.status,calls:run?.calls.length??0,
        mainExpansions:expansions.reduce((total,count)=>total+count,0),
        maxInvocationExpansions:Math.max(0,...expansions),
        sharedGroundedFacts:run?.assessments.reduce((sum,row)=>sum+(row.search?.sharedGroundedFacts??0),0)??0,ms:performance.now()-started};
    return {metrics,archive,original,projected,compiled,run,expected,contextText};
}

async function exportTrace(dir,row){
    await mkdir(dir);
    const {archive,original,projected,compiled,run,expected,contextText}=row;
    const files={
        'source.sop':valueCircuit('finite-source-snapshot',archive),
        'original.sop':original+'\n',
        'projection.sop':valueCircuit('typed-obligation-projection',projected),
        'request.sop':projected.requestText,
        'constraints.sop':contextText,
        'catalog.sop':compiled.catalogText,'bindings.sop':compiled.bindingText,
        'initial-facts.sop':compiled.knowledgeText,
        'trace.sop':run.traceText,'progress.sop':run.progressText,'report.sop':run.reportText,'final-facts.sop':run.stateText,
        'independent-evaluation.sop':valueCircuit('independent-evaluation',expected),
        ...Object.fromEntries(run.plans.map((plan,index)=>['plan-'+(index+1)+'.sop',plan.text])),
        ...Object.fromEntries(run.observations.map((receipt,index)=>['observation-'+(index+1)+'.sop',receipt.text]))
    };
    await Promise.all(Object.entries(files).map(([file,text])=>writeFile(join(dir,file),text,{flag:'wx'})));
}

const combinations=[[4,1,4096],[16,1,4096],[64,1,4096],[256,1,4096],
    [16,2,4096],[16,3,4096],[16,3,15000],[16,4,15000],[16,4,4096]];
const summaries=[];
if(output)await mkdir(output);
for(const [size,families,cap] of combinations){
    const runs=[];
    let first;
    for(let repetition=0;repetition<3;repetition++){
        const row=await evaluate(size,families,cap);
        first??=row;
        runs.push(row.metrics);
    }
    summaries.push({size,families,cap,statuses:runs.map(row=>row.status),
        calls:median(runs.map(row=>row.calls)),mainExpansions:median(runs.map(row=>row.mainExpansions)),
        maxInvocationExpansions:Math.max(...runs.map(row=>row.maxInvocationExpansions)),
        sharedGroundedFacts:median(runs.map(row=>row.sharedGroundedFacts)),ms:median(runs.map(row=>row.ms))});
    if(output&&(size===4||families===4))await exportTrace(join(output,families===4?'four-families-'+cap:'complete'),first);
}
if(output){
    await exportTrace(join(output,'incomplete'),await evaluate(4,1,4096,{incomplete:true}));
    await writeFile(join(output,'matrix.sop'),valueCircuit('typed-obligation-search-matrix',summaries),{flag:'wx'});
}
console.table(summaries.map(row=>({...row,statuses:row.statuses.join(', '),ms:Number(row.ms.toFixed(1))})));
