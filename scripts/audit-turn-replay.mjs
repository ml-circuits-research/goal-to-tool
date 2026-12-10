// First-party isolated fixture based on the structured-table Calcite regression.
import {isDeepStrictEqual} from 'node:util';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {installIntentRoles} from '../skills/agenda-routing/catalog.mjs';
import {buildToolCatalog,cognitiveResult} from '../tools/default/index.mjs';
import {createTableSource,groundTableQuery,structuredTableTools,tableReadTool,tableIntentRouting}
    from '../skills/structured-table/index.mjs';

export async function replaySelectedSource() {
    const source=await createTableSource({id:'audit-rocks',title:'Rock measurements',record:'sample',identity:'entity',
        columns:[{id:'entity',label:'sample name',type:'text'},{id:'hardness',label:'hardness',type:'integer'}],
        rows:[{id:'calcite-row',cells:{entity:'Calcite',hardness:3}}]});
    const definitions=structuredTableTools;
    const compiled=installIntentRoles(buildToolCatalog(definitions),tableIntentRouting());
    const bound=(feature,entity)=>'@g semantic-goal.query concept="'+feature+'" possessor="'+entity+'" source="audit-rocks"';
    async function replay(id,sop,{unread=[],table=source,expected}={}) {
        const reading=checkSemanticGoal(sop);
        const record={id,sop,readings:reading.ok?'valid':'invalid'};
        if(!reading.ok) return {...record,blocked:'semantic-schema',findings:reading.findings.map(f=>f.code),calls:[]};
        if(unread.length) return {...record,blocked:'partial-reading',unreadCount:unread.length,calls:[]};
        const plan=groundTableQuery(sop,{table:source});
        if(!plan) return {...record,blocked:'no-admissible-projection',calls:[]};
        const session=createThinkingSession({definitions,compiled,context:{table}});
        try {
            const response=await session.submitText(plan.requestText);
            const calls=response.result.calls.map(call=>call.tool);
            const observation=cognitiveResult(response.result,tableReadTool);
            const report={...record,request:plan.requestText,planner:response.status,calls};
            if(!observation) return {...report,blocked:calls.length?'source-prerequisite':'planning',observation:'absent'};
            const {evidence,value,status}=observation;
            if(status!=='ok') return {...report,blocked:'registered-tool-returned-'+status,
                observation:status,complete:observation.complete};
            const actual=evidence.map(({sourceId,version,rowId,columnId,value})=>({sourceId,version,rowId,columnId,value}));
            const checked=expected!==undefined&&isDeepStrictEqual(actual,[{
                sourceId:source.id,version:source.version,rowId:'calcite-row',columnId:'hardness',value:expected
            }]);
            return {...report,observation:status,complete:observation.complete,
                source:{id:value.sourceId,version:value.version},evidence:actual,
                numericWitness:checked?'verified':'contradiction'};
        } finally { session.close?.(); }
    }
    const solved=await replay('typed-source-control',bound('hardness','Calcite'),{expected:3});
    const cases=[
        solved,
        await replay('malformed-circuit',bound('hardness','Calcite')+' extra=unknown'),
        await replay('documented-unread',bound('hardness','Calcite'),{unread:['qualifier']}),
        await replay('valid-goal-no-matching-role',bound('conductivity','Calcite')),
        await replay('valid-goal-missing-record',bound('hardness','Quartz')),
        await replay('source-not-selected',bound('hardness','Calcite'),{table:()=>null})
    ];
    const passing=solved.numericWitness==='verified'&&solved.planner==='solved';
    // Attribute executable coverage only to implementations actually reached.
    return {cases,toolChecks:solved.calls.map(name=>({name,status:passing?'passed':'failed',
        fixture:'typed-source-control',calls:solved.calls.length}))};
}

export async function replayReviewedWorkspace(panel,capture) {
    const {createHash}=await import('node:crypto');
    if(createHash('sha256').update(panel).digest('hex')!=='1e0d96ad3da725b27dd62e364ed90f64bb309bb5fd92075ac752edaac46405e0')
        throw Error('Reviewed replay requires the unmodified workspace confirmation panel');
    const {defaultTools,cognitiveRequest}=await import('../tools/default/index.mjs');
    const {readFile}=await import('node:fs/promises');
    const {createWorkspaceReadProjector}=await import('../skills/dialogue/workspace-read.mjs');
    const routingText=await readFile(new URL('../catalog/default/intent-providers.sop',import.meta.url),'utf8');
    const catalogText=await readFile(new URL('../skills/dialogue/workspace-read.sop',import.meta.url),'utf8');
    const project=createWorkspaceReadProjector({source:catalogText,routingText,definitions:defaultTools});
    const {cases}=JSON.parse(panel);
    const {rows,runtime}=capture;
    const examples=[
        ['task-count-01','task.list',{status:'active'},'semantic-to-intent coverage'],
        ['summary-00','history.summarize',{limit:1000},'semantic-to-intent coverage'],
        ['facts-04','memory.list-facts',{},'verified observation to visible answer coverage']
    ];
    const outputs=[];
    for(const [id,provider,input,obligation] of examples) {
        const fixture=cases.find(row=>row.id===id), captured=rows.find(row=>row.id===id);
        if(!fixture||!captured) throw Error('Capture omitted reviewed case '+id);
        const original=captured.observed.semantic;
        if(!checkSemanticGoal(original).ok) throw Error('Even the original schema must pass in reviewed case '+id);
        const proposal=cognitiveRequest(provider,input);
        if(!checkSemanticGoal(proposal).ok) throw Error('Malformed proposed native request');
        const history=structuredClone(fixture.history);
        const session=createThinkingSession({definitions:defaultTools,...structuredClone(fixture.workspace),historySource:()=>history});
        const before=session.workspace.revision;
        try {
            const response=await session.submitText(proposal);
            const actual=cognitiveResult(response.result,provider);
            const {expectation}=fixture;
            const receipt=actual?.complete===true&&actual.status==='ok';
            let checked;
            if(expectation.kind==='summary') {
                checked=actual?.value.turns===expectation.count&&isDeepStrictEqual(actual?.value.statusCounts,expectation.statusCounts);
            } else {
                checked=actual?.value.total===expectation.count&&isDeepStrictEqual(actual?.value.rows.map(row=>row.id).sort(),[...expectation.ids].sort())&&
                    (expectation.status===undefined||actual?.value.rows.every(row=>row.status===expectation.status))&&
                    expectation.allow.every(item=>JSON.stringify(actual.value.rows).includes(item));
            }
            const originalProjection=project({goals:[{sop:original}],unread:[],syntax:[]},{text:fixture.text,mode:'strict'});
            outputs.push({id,input:fixture.text,original,obligation,originalProjection:originalProjection?.intent??null,
                priorCalls:captured.observed.calls.map(call=>call.handler??call.tool),
                priorOutcome:captured.stage,proposal,provider,expected:expectation,actual:actual?.value,
                planner:response.status,calls:response.result.calls.map(call=>call.tool),
                verified:receipt&&checked,revisionUnchanged:session.workspace.revision===before});
        } finally { session.close?.(); }
    }
    return {capturedHost:runtime.hostRevision,cases:outputs};
}
