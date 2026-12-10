// Audit captured observations and trusted registered tool definitions without mutating the source artifacts.
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {checkSemanticGoal} from '../lib/semantic-goal.mjs';
import {parseSop} from '../lib/sop.mjs';
import {buildToolCatalog,registerToolDefinitions,defaultTools} from '../tools/default/index.mjs';
import {conversationToolDefinitions} from '../tools/conversation-tools.mjs';
import {prepareReferenceIntents} from '../skills/agenda-routing/reference.mjs';
import {rememberedArticleTools} from '../skills/remembered-article/index.mjs';
import {corroborateEvidenceSearchTools} from '../skills/semantic-evidence-search/window-tool.mjs';
import {supportingExcerptTools} from '../skills/semantic-evidence-search/supporting-excerpt-tool.mjs';
import {structuredTableTools,tableIntentRouting} from '../skills/structured-table/index.mjs';
import {runDefaultToolsDemo} from './default-tools-demo.mjs';
import {replaySelectedSource,replayReviewedWorkspace} from './audit-turn-replay.mjs';

const has=(value,key)=>value!=null&&Object.hasOwn(value,key);
const array=value=>Array.isArray(value)?value:[];
const nonempty=value=>typeof value==='string'&&Boolean(value.trim());
const tally=(counts,key)=>{counts[key]=(counts[key]??0)+1;};
const compactFinding=({code,key,wire})=>({code,...(key&&{key}),...(wire&&{wire})});
const attemptReport=attempt=>({
    status:attempt.status??'unobserved',
    ...(attempt.reader&&{reader:attempt.reader}),
    ...(attempt.phase&&{phase:attempt.phase}),
    ...(array(attempt.unread).length&&{unreadCount:attempt.unread.length}),
    ...(array(attempt.findings).length&&{reportedFindings:attempt.findings.map(compactFinding)})
});

function splitDetail(detail) {
    if(typeof detail!=='string') return undefined;
    if(!detail.trim()) return [];
    return detail.trim().split(/\r?\n[\t ]*\r?\n/gu).filter(Boolean);
}

export function auditSemanticStage(stage) {
    if(!stage||typeof stage!=='object') return {status:'invalid-capture'};
    const {circuits,unread,error,captured}=stage;
    const incomplete=array(unread).length>0;
    const common={...(incomplete&&{unreadCount:unread.length}),...(error&&{reportedReaderError:true})};
    if(captured===false||circuits===undefined) return {status:'unobserved-output',...common};
    if(!Array.isArray(circuits)) return {status:'invalid-capture',...common};
    if(!circuits.length) return {status:'empty-output',...common};
    const findings=[];
    for(const [index,circuit] of circuits.entries()) {
        if(!nonempty(circuit)) {
            findings.push({index,findings:[{code:'empty-circuit-record'}]});
            continue;
        }
        const validation=checkSemanticGoal(circuit);
        if(!validation.ok) findings.push({index,findings:validation.findings.map(compactFinding)});
    }
    return {status:findings.length?'invalid-circuit':circuits.length===1?'valid-single':'valid-multiple',
        circuits:circuits.length,...common,...(findings.length&&{findings})};
}

function turnStages(turn) {
    if(Array.isArray(turn.semanticGoals)) return {recorded:true,stages:[{circuits:turn.semanticGoals,unread:turn.unread,error:turn.error}]};
    if(has(turn,'semanticStages')) return {recorded:Array.isArray(turn.semanticStages),stages:array(turn.semanticStages)};
    if(has(turn,'semanticGoal')||has(turn,'observedSemanticGoal')||has(turn,'originalSemanticGoal')) {
        const detail=turn.semanticGoal??turn.observedSemanticGoal??turn.originalSemanticGoal;
        const hasStage=typeof detail==='string'&&(Boolean(detail)||Boolean(turn.semanticSummary));
        return {recorded:hasStage,stages:hasStage?[{circuits:splitDetail(detail)}]:[]};
    }
    if(has(turn,'semantic')) {
        // Legacy capture uses a string only at a recorded stage. Null means no
        // string was retained, and cannot establish an explicit empty output.
        return {recorded:turn.semantic!=null,stages:turn.semantic==null?[]:[{circuits:splitDetail(turn.semantic)}]};
    }
    if(has(turn,'sop')) {
        return {recorded:turn.sop!=null,stages:turn.sop==null?[]:[{circuits:splitDetail(turn.sop)}]};
    }
    if(!Array.isArray(turn.stages)) return {recorded:false,stages:[]};
    return {recorded:true,stages:turn.stages.filter(stage=>stage?.stage===2).map(stage=>{
        const pieces=splitDetail(stage.detail);
        if(!pieces) return {};
        // UI stage 2 mixes proof-board/routing stages and reader diagnostics in
        // the same text channel. Identify documented summaries before using it.
        const summary=String(stage.summary??'');
        if(!/^(?:(?:query|task|info|prediction|preference|constraint|assertion|state|conditional|observation|goal)(?:, |$))+$/u.test(summary)&&
            summary!=='No goal returned'&&summary!=='Confirmed reading') return {captured:false};
        const diagnostic=pieces.find(chunk=>/^(?:Unread parts:|Unread:)/u.test(chunk));
        return {circuits:pieces.filter(chunk=>chunk!==diagnostic),
            ...(diagnostic&&{unread:[diagnostic],error:diagnostic})};
    })};
}

export function auditTurn(turn,id) {
    const {recorded,stages}=turnStages(turn);
    const readings=stages.map(auditSemanticStage);
    const attempts=array(turn.interpretation?.attempts??turn.attempts)
        .filter(attempt=>typeof attempt?.status==='string').map(attemptReport);
    return {id,stageStatus:readings.length?'observed-stage':recorded?'missing-stage':'unobserved-stage',
        readings,attempts};
}

function enumerate(input) {
    if(Array.isArray(input)) return input.map((turn,index)=>[turn,turn.id??turn.row??index]);
    if(Array.isArray(input.rows)) return [...input.rows,...array(input.controls)]
        .map((turn,index)=>[turn,turn.scenario===undefined?turn.id??index:[turn.reader,turn.scenario,turn.turn].join(':')]);
    if(Array.isArray(input.turns)||Array.isArray(input.cases)||Array.isArray(input.output)||Array.isArray(input.evidence)||Array.isArray(input.candidates))
        return enumerate(input.turns??input.cases??input.output??input.evidence??input.candidates);
    if(Array.isArray(input.results)) return input.results.flatMap((entry,index)=>{
        const arms=['before','after'].filter(key=>entry[key]&&typeof entry[key]==='object');
        return arms.length?arms.map(arm=>[entry[arm],[entry.id??index,entry.turn??0,arm].join(':')]):[[entry,entry.id??index]];
    });
    throw new TypeError('Expected an array of turns or a recognized collection of recorded turns');
}

export async function auditExpectedProposals(file,fixture) {
    const circuits=[],limits=[];
    function visit(value) {
        if(Array.isArray(value)) for(const entry of value) visit(entry);
        else if(value&&typeof value==='object') for(const [key,child] of Object.entries(value)) {
            if(key==='proposedExpectedSemanticGoals') {
                if(!Array.isArray(child)||!child.length||!child.every(nonempty)) throw Error('Malformed expected semantic proposal');
                circuits.push(...child);
            } else if(key==='proposedExpectedSemanticGoalsByTurn') {
                for(const choices of Object.values(child)) visit({proposedExpectedSemanticGoals:choices});
            } else visit(child);
        }
    }
    visit(fixture);
    for(const proposal of array(fixture.proposals)) {
        if(proposal.limit) limits.push(...array(proposal.indices));
        const source=JSON.parse(await readFile(resolve(dirname(file),proposal.capture),'utf8'));
        const rows=source[proposal.field];
        const bySourceId=proposal.capture.endsWith('/nq-runtime-readings.json');
        if(!Array.isArray(rows)||!Array.isArray(proposal.indices)||!proposal.indices.every(index=>
            Number.isSafeInteger(index)&&Boolean(bySourceId?rows.some(row=>row.row===index):rows[index])))
            throw Error('Expected semantic proposal references an absent capture row');
    }
    if(!circuits.length) throw Error('No expected semantic-goal proposals');
    const audited=auditSemanticStage({circuits});
    return {proposals:circuits.length,referencedRowsWithLimits:limits.length,invalid:audited.findings??[]};
}

export function auditTrace(input) {
    const turns=enumerate(input).map(([turn,id])=>auditTurn(turn,id));
    const aggregate={turns:turns.length,stagePresence:{},stageOutcomes:{},attemptStatuses:{},findings:{},
        stagesWithUnread:0,attemptsWithUnread:0};
    for(const turn of turns) {
        tally(aggregate.stagePresence,turn.stageStatus);
        for(const reading of turn.readings) {
            tally(aggregate.stageOutcomes,reading.status);
            aggregate.stagesWithUnread+=Number(Boolean(reading.unreadCount));
            for(const circuit of reading.findings??[]) for(const finding of circuit.findings) tally(aggregate.findings,finding.code);
        }
        for(const attempt of turn.attempts) {
            tally(aggregate.attemptStatuses,attempt.status);
            aggregate.attemptsWithUnread+=Number(Boolean(attempt.unreadCount));
        }
    }
    return {aggregate,turns};
}

function metadataFindings(definition) {
    const issues=[];
    for(const key of ['description','family','semantics','limits'])
        if(!nonempty(definition[key])) issues.push({severity:'coverage',code:'missing-'+key});
    if(typeof definition.run!=='function') issues.push({severity:'contradiction',code:'missing-handler'});
    if(!['read','pure','write'].includes(definition.kind??'pure')) issues.push({severity:'contradiction',code:'invalid-kind'});
    if(!Array.isArray(definition.inputFields)) issues.push({severity:'contradiction',code:'missing-input-schema'});
    const fields=new Set();
    for(const field of array(definition.inputFields)) {
        if(!nonempty(field?.name)||!nonempty(field?.datatype)||fields.has(field.name))
            issues.push({severity:'contradiction',code:'malformed-or-duplicate-input-field'});
        if(field?.name) fields.add(field.name);
    }
    if(!definition.sample?.input) issues.push({severity:'coverage',code:'no-declared-sample'});
    return issues;
}

export function auditToolDefinitions(definitions,{compiled,probes=[]}={}) {
    const byName=new Map(), reports=[], edges=[], dataProblems=[];
    for(const definition of definitions) {
        const name=definition.name;
        const issues=metadataFindings(definition);
        if(!nonempty(name)||byName.has(name)) issues.push({severity:'contradiction',code:'missing-or-duplicate-tool-name'});
        byName.set(name,definition);
        reports.push({name,family:definition.family,kind:definition.kind??'pure',issues});
    }
    const reportOf=new Map(reports.map(report=>[report.name,report]));
    for(const definition of definitions) {
        const {name}=definition;
        const ports=new Set();
        for(const dep of array(definition.dependencies)) {
            const provider=byName.get(dep?.tool);
            const alias=dep?.as;
            const issues=[];
            if(!provider) issues.push({severity:'contradiction',code:'missing-dependency-provider'});
            if(typeof alias!=='string'||!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(alias)||ports.has(alias))
                issues.push({severity:'contradiction',code:'invalid-or-duplicate-dependency-port'});
            ports.add(alias);
            if(provider&&provider.name===name) issues.push({severity:'contradiction',code:'self-dependency'});
            const requiring=provider&&array(provider.inputFields).filter(field=>field?.required!==false);
            for(const field of requiring??[]) {
                const shared=array(definition.inputFields).find(own=>own?.name===field.name);
                if(!shared||shared.required===false) issues.push({severity:'coverage',code:'prerequisite-input-not-required',field:field.name});
            }
            edges.push({consumer:name,provider:dep?.tool,port:alias,issues});
        }
    }
    const active=new Set(), visited=new Set(), cycle=new Set();
    function walk(name) {
        if(active.has(name)) {
            for(const member of [...active].slice([...active].indexOf(name))) cycle.add(member);
        } else if(!visited.has(name)) {
            active.add(name);
            for(const dep of array(byName.get(name)?.dependencies)) if(byName.has(dep?.tool)) walk(dep.tool);
            active.delete(name);
            visited.add(name);
        }
    }
    byName.forEach((_,name)=>walk(name));
    for(const name of cycle) reportOf.get(name).issues.push({severity:'contradiction',code:'dependency-cycle'});
    let registration, bindingBytes;
    try {
        const pack=compiled??buildToolCatalog(definitions);
        bindingBytes=Buffer.byteLength(pack.bindingText);
        const registered=registerToolDefinitions(definitions,{compiled:pack});
        registration={status:registered.inspection.status,ready:registered.inspection.ready,bindingBytes,issues:registered.inspection.issues};
        for(const issue of registration.issues) reportOf.get(issue.tool)?.issues.push({severity:'contradiction',code:issue.code});
        const expected=compiled?.catalogText&&parseSop(compiled.catalogText).wires
            .filter(wire=>wire.type==='tool.spec').map(wire=>wire.name);
        if(expected) for(const name of byName.keys()) if(!expected.includes(name)) {
            reportOf.get(name).issues.push({severity:'contradiction',code:'registration-contract-missing'});
        }
    } catch(error) {
        registration={status:'invalid',...(bindingBytes!==undefined&&{bindingBytes}),message:error.message};
    }
    for(const edge of edges) for(const issue of edge.issues)
        if(issue.severity==='contradiction') dataProblems.push(edge.consumer);
    const checks=new Map(probes.map(probe=>[probe.name,probe]));
    const coverage={}, defects={};
    for(const report of reports) {
        report.probe=checks.get(report.name)??{status:'untested'};
        tally(coverage,report.probe.status);
        for(const issue of report.issues) tally(defects,issue.code);
    }
    for(const edge of edges) for(const issue of edge.issues) tally(defects,issue.code);
    return {aggregate:{definitions:reports.length,dependencyEdges:edges.length,registration,
        toolsWithContractContradiction:new Set([...dataProblems,...reports.filter(report=>report.issues.some(issue=>issue.severity==='contradiction')).map(report=>report.name)]).size,
        coverage,defects},reports,edges};
}

async function builtInDefinitions(profile) {
    if(profile==='default') return {definitions:defaultTools};
    if(profile==='conversation') return {definitions:conversationToolDefinitions};
    if(!['native','optional','passage','article','table'].includes(profile)) throw new RangeError('Unknown registry profile '+profile);
    const read=path=>readFile(new URL(path,import.meta.url),'utf8');
    const routing=await Promise.all(['../skills/agenda-routing/policy.sop','../skills/agenda-routing/consumer-intents.sop',
        '../skills/reference-request/routing.sop','../catalog/default/intent-providers.sop'].map(read));
    const extras=[];
    if(['optional','article'].includes(profile)) {
        extras.push(...rememberedArticleTools);
        routing.push(await read('../skills/remembered-article/routing.sop'));
    }
    if(['optional','passage'].includes(profile)) {
        extras.push(...corroborateEvidenceSearchTools,...supportingExcerptTools);
        routing.push(...await Promise.all(['../skills/semantic-evidence-search/window-intent.sop',
            '../skills/semantic-evidence-search/supporting-excerpt-intent.sop'].map(read)));
    }
    if(['optional','table'].includes(profile)) {
        extras.push(...structuredTableTools);
        routing.push(tableIntentRouting());
    }
    return prepareReferenceIntents([...conversationToolDefinitions,...new Map(extras.map(tool=>[tool.name,tool])).values()],routing.join('\n'));
}

async function main() {
    const args=process.argv.slice(2), files=[], profiles=[], expected=[];
    let probes=false,detail=false,modulePath,workspaceFiles;
    while(args.length) {
        const arg=args.shift();
        if(arg==='--probe') probes=true;
        else if(arg==='--detail') detail=true;
        else if(arg==='--workspace-replay') {
            workspaceFiles=args.splice(0,2);
            if(workspaceFiles.length!==2||workspaceFiles.some(file=>file.startsWith('--'))) throw Error('Expected PANEL and CAPTURE files');
        }
        else if(arg==='--tools'||arg==='--registry'||arg==='--expected') {
            const value=args.shift();
            if(!value||value.startsWith('--')) throw Error('Missing option value for '+arg);
            if(arg==='--tools') profiles.push(value);
            else if(arg==='--expected') expected.push(value);
            else modulePath=value;
        } else if(arg.startsWith('--')) throw Error('Unknown option '+arg);
        else files.push(arg);
    }
    if(!files.length&&!profiles.length&&!modulePath&&!probes&&!workspaceFiles&&!expected.length)
        throw Error('Usage: node scripts/audit-turns.mjs [--tools default|conversation|native|passage|article|table|optional] [--registry TRUSTED_MODULE] [--expected FIXTURE] [--probe] [--detail] [--workspace-replay PANEL CAPTURE] [CAPTURE.json[.gz] ...]');
    const inputReports=[];
    for(const file of files) {
        const bytes=await readFile(file);
        const report=auditTrace(JSON.parse((file.endsWith('.gz')?gunzipSync(bytes):bytes).toString('utf8')));
        inputReports.push({file,...(detail?report:report.aggregate)});
    }
    let defaultChecks=[], replay;
    if(probes) {
        const exercised=await runDefaultToolsDemo();
        defaultChecks=exercised.cases.map(row=>({name:row.name,status:row.passed?'passed':'failed',
            calls:row.run.calls.length,...(!row.passed&&{issues:row.issues})}));
        replay=await replaySelectedSource();
    }
    const registries=[];
    for(const profile of profiles.length?profiles:probes?['optional']:[]) {
        const {definitions,compiled}=await builtInDefinitions(profile);
        const report=auditToolDefinitions(definitions,{compiled,probes:[...defaultChecks,...array(replay?.toolChecks)]});
        registries.push({profile,...(detail?report:report.aggregate)});
    }
    if(modulePath) {
        const trusted=await import(pathToFileURL(resolve(modulePath)));
        if(!Array.isArray(trusted.definitions)) throw Error('Trusted registry module must export definitions');
        const report=auditToolDefinitions(trusted.definitions,{compiled:trusted.compiled});
        registries.push({profile:'supplied',...(detail?report:report.aggregate)});
    }
    const workspaceReplay=workspaceFiles&&await replayReviewedWorkspace(
        await readFile(workspaceFiles[0]),JSON.parse(await readFile(workspaceFiles[1],'utf8')));
    const proposals=[];
    for(const file of expected) {
        const audit=await auditExpectedProposals(file,JSON.parse(await readFile(file,'utf8')));
        proposals.push({file,...audit});
        if(audit.invalid.length) process.exitCode=1;
    }
    console.log(JSON.stringify({traces:inputReports,registries,...(proposals.length&&{proposals}),...(replay&&{sourceReplay:replay}),
        ...(workspaceReplay&&{workspaceReplay})},null,2));
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main();
