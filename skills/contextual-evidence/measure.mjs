import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {evidenceTools,groundPassageQuestion} from '../evidence-qa/index.mjs';
import {createReadingSource} from '../evidence-qa/reading-source.mjs';
import {createContextualEvidence} from './index.mjs';
import {development,sealed} from './pilot.mjs';

const {values} = parseArgs({options:{phase:{type:'string'},output:{type:'string'},selection:{type:'string'}}});
if (!['development','sealed'].includes(values.phase) || !values.output || values.phase === 'sealed' && !values.selection)
    throw Error('Use --phase development|sealed --output report.json [--selection development.json]');
const readerPath = new URL('../../dist/passage-qa.mjs',import.meta.url);
const {openPassageQA} = await import(readerPath);
const assets = await readFile(new URL('../../dist/passage-qa-assets.zip',import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const modelSha256 = digest(assets);
if (modelSha256 !== 'b90c69ef2a9253dfa546636232077f05acc0e3d82989e60fa4a1336b0abd0413')
    throw Error('Expected the previously shipped passage reader model');
const chosen = values.phase === 'sealed' ? JSON.parse(await readFile(values.selection,'utf8')).chosen : null;
if (values.phase === 'sealed' && !['whole','window'].includes(chosen)) throw Error('Use measured development selection');
const modes = chosen ? [chosen] : ['whole','window'];
const reader = await openPassageQA({assets});
const compiled = buildToolCatalog(evidenceTools);
const ref = id => ({$ref:id});
const slot = {when:'time',where:'location',what:'theme',who:'agent'};
const normalize = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter(word => !['a','an','the'].includes(word)) ?? [];

function witness(row) {
    const {wh,subject,verb,tail} = row;
    const firstWho = !subject && wh === 'who';
    const text = !verb ? 'And '+wh+'?' : [wh,...(firstWho ? [] : ['did',subject]),verb,tail].filter(Boolean).join(' ')+'?';
    const syntax = serializeCircuit(!verb
        ? [{id:ref('q'),type:'syntax.clause',form:'fragment',discourse:'and',modifier:wh}]
        : [{id:ref('q'),type:'syntax.clause',form:'interrogative',modifier:wh,verb,...(!firstWho && {auxiliary:'did'}),
            subject:ref('actor'),...(tail && {complement:ref('object')})},
        {id:ref('actor'),type:'syntax.nominal',head:subject??'who'},
        ...(tail ? [{id:ref('object'),type:'syntax.nominal',head:tail}] : [])]);
    const sop = emitSemantic([{id:ref('q'),type:'semantic-goal.query',concept:verb??wh,[slot[wh]]:'asked',
        ...(subject && wh !== 'who' && {agent:ref('actor')})},
    ...(subject && wh !== 'who' ? [{id:ref('actor'),type:'semantic-goal.query',name:subject.split(/\s+/u)}] : [])]);
    return {text:text[0].toUpperCase()+text.slice(1),syntax:[syntax.trim()],sop,unread:[]};
}
const session = (source,answer) => createThinkingSession({compiled,definitions:evidenceTools,
    context:{readingSource:source,passageQA:()=>({answer})}});
async function execute(plan,host) {
    if (plan.status !== 'grounded') return {answer:null,state:plan.reason??plan.status};
    const response = await host.submitText(plan.requestText);
    return {answer:response.observation?.value?.answer??null,state:response.status,response};
}
async function run(item) {
    const source = createReadingSource();
    await source.set(item.story);
    const before = source.current(), first = witness(item.first), next = witness(item.next);
    const host = session(source,reader.answer);
    const initial = await execute(groundPassageQuestion(first.sop,{...first,sourceId:before.id}),host);
    const checkers = modes.map(mode => [mode,createContextualEvidence({readingSource:source,reader,mode})]);
    for (const [,checker] of checkers) checker.observe({turn:1,response:initial.response,selectionEligible:true});
    if (item.control === 'changed-source') await source.set('Mina Ortiz packed the tools at West Depot on Sunday.');
    const passage = source.current();
    const direct = await reader.answer({question:next.text,passages:[passage]});
    const current = await execute(groundPassageQuestion(next.sop,{...next,sourceId:passage.id}),host);
    const results = {direct:{answer:direct.answer??null,state:direct.status},current:{answer:current.answer,state:current.state}};
    for (const [mode,checker] of checkers) {
        const turn = item.control === 'stale-turn' ? 3 : 2;
        const plan = checker.ground(next.sop,{...next,turn,sourceId:passage.id});
        const result = await execute(plan,session(source,checker.answer));
        const verified = result.answer && checker.validate({turn,plan,response:result.response});
        results[mode] = {answer:verified ? result.answer : null,state:verified ? 'verified' : result.answer ? 'unverified' : result.state,
            attempted:plan.status === 'grounded'};
    }
    return {id:item.id,expected:item.next.answer,initial:initial.answer!==null,results};
}
function pair(expected,answer) {
    const a = normalize(answer??''), b = normalize(expected), available = [...b];
    if (!a.length || !b.length) return {exact:Number(a.length===b.length),f1:Number(a.length===b.length)};
    let common = 0;
    for (const term of a) {
        const index = available.indexOf(term);
        if (index >= 0) {common++; available.splice(index,1);}
    }
    return {exact:Number(a.join(' ')===b.join(' ')),f1:2*common/(a.length+b.length)};
}
function measure(rows,mode) {
    const report = {positive:0,positiveExact:0,positiveF1:0,controls:0,controlsAbstained:0,wrong:0,abstained:0,attempted:0};
    for (const row of rows) {
        const {answer,attempted} = row.results[mode], scored = pair(row.expected,answer);
        if (row.expected) {
            report.positive++;
            report.positiveExact += scored.exact;
            report.positiveF1 += scored.f1;
        } else {
            report.controls++;
            report.controlsAbstained += Number(!answer);
        }
        report.attempted += Number(Boolean(attempted));
        report.wrong += Number(Boolean(answer) && !scored.exact);
        report.abstained += Number(!answer);
    }
    report.objective = report.positiveExact - 2*report.wrong;
    return report;
}
const results = [];
try {
    for (const item of values.phase === 'development' ? development : sealed) results.push(await run(item));
} finally {await reader.close();}
const metrics = Object.fromEntries(['direct','current',...modes].map(mode => [mode,measure(results,mode)]));
const decision = chosen ?? [...modes].sort((a,b) => metrics[b].objective-metrics[a].objective ||
    metrics[a].wrong-metrics[b].wrong || metrics[a].attempted-metrics[b].attempted)[0];
const report = {phase:values.phase,chosen:decision,cases:results.length,initialVerified:results.filter(row=>row.initial).length,
    modelSha256,metrics,
    outcomes:results.map(row=>({id:row.id,positive:Boolean(row.expected),initial:row.initial,
        modes:Object.fromEntries(Object.entries(row.results).map(([mode,item])=>[
            mode,{state:item.state,accepted:Boolean(item.answer),...pair(row.expected,item.answer)},
        ]))})),
};
const output = JSON.stringify(report,null,2)+'\n';
await writeFile(values.output,output);
process.stdout.write(output);
