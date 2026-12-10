import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {createPassageReaderV2} from './index.mjs';
import {openRobertaReader} from './roberta.mjs';
import {development,sealed} from './prose.mjs';

const {values} = parseArgs({options:{phase:{type:'string'},output:{type:'string'},selection:{type:'string'},
    source:{type:'string'},host:{type:'string'},roberta:{type:'string'},noPrior:{type:'boolean'}}});
const phase = values.phase;
if (!['development','sealed','classic'].includes(phase) || !values.output || phase!=='development' && !values.selection ||
    phase==='classic' && !values.source) throw Error('Use --phase development|sealed|classic --output report.json and the required selection/source');
const selected = phase==='development'?null:JSON.parse(await readFile(values.selection,'utf8')).selected;
if (phase!=='development' && !['rescue','guarded','roberta-5','roberta-8'].includes(selected)) throw Error('Invalid development decision');
const sha = input=>createHash('sha256').update(input).digest('hex');
const assets = await readFile(new URL('../../dist/passage-qa-assets.zip',import.meta.url));
const modelSha256 = sha(assets);
if (modelSha256!=='b90c69ef2a9253dfa546636232077f05acc0e3d82989e60fa4a1336b0abd0413')
    throw Error('Reader weights differ from the shipped model');
const {openPassageQA} = await import('../../dist/passage-qa.mjs');
const base = await openPassageQA({assets});
const focused = await openPassageQA({assets,minimumMargin:8});
const candidates = ['rescue','guarded','roberta-5','roberta-8'];
const policies = ['baseline',...(selected?[selected]:candidates)];
const robertaAssets = policies.some(policy=>policy.startsWith('roberta-'))
    ? await readFile(values.roberta??new URL('./tinyroberta.zip',import.meta.url)) : null;
const roberta = robertaAssets && await openRobertaReader({assets:robertaAssets,wasmAssets:assets,minimumMargin:5});
const resources = {readers:new Map()};
const hostRelease = '8f072010702cb685510e8b077152ed4bf8215b3f';
const clean = value=>value.toLowerCase().replace(/[\p{P}\p{S}]/gu,'').replace(/\b(?:a|an|the)\b/gu,' ').trim()
    .split(/\s+/u).filter(Boolean);
const pairs = (answer,expected)=>{
    const match = answer.join(' ')===expected.join(' ');
    if (!answer.length || !expected.length) return {em:Number(match),f1:Number(match)};
    const missing = [...expected];
    let common = 0;
    for (const term of answer) {
        const index = missing.indexOf(term);
        if (index!==-1) {common++; missing.splice(index,1);}
    }
    return {em:Number(match),f1:2*common/(answer.length+expected.length)};
};
function exact(answer,aliases) {
    const normalized = clean(answer??'');
    const scores = (aliases.length?aliases:['']).map(gold=>pairs(normalized,clean(gold)));
    return {em:Math.max(...scores.map(item=>item.em)),f1:Math.max(...scores.map(item=>item.f1))};
}
function classicInputs(bytes) {
    if (sha(bytes)!=='80a5225e94905956a6446d296ca1093975c4d3b3260f1d6c8f68bc2ab77182d8')
        throw Error('Expected untouched official SQuAD2 dev file');
    const source = JSON.parse(bytes).data;
    const rows = source.flatMap(article=>article.paragraphs.flatMap(paragraph=>paragraph.qas.map(item=>({
        id:item.id,question:item.question,aliases:item.is_impossible?[]:item.answers.map(a=>a.text),text:paragraph.context,
        phase:parseInt(sha('miniqa/article/'+article.title)[0],16)%2,
    }))));
    const used = new Set();
    for (const priorPhase of [0,1]) for (const answerable of [true,false]) {
        const prior = rows.filter(row=>row.phase===priorPhase && Boolean(row.aliases.length)===answerable)
            .sort((a,b)=>sha('miniqa/q/'+a.id).localeCompare(sha('miniqa/q/'+b.id))).slice(0,48);
        for (const row of prior) used.add(row.id);
    }
    return [true,false].flatMap(answerable=>rows.filter(row=>!used.has(row.id) && Boolean(row.aliases.length)===answerable &&
        row.text.length<=10000 && row.question.length<=512).sort((a,b)=>
        sha('v2-blind/fresh-v1/'+a.id).localeCompare(sha('v2-blind/fresh-v1/'+b.id))).slice(0,48));
}
const inputs = phase==='classic'?classicInputs(await readFile(values.source)):(phase==='sealed'?sealed:development)
    .flatMap(passage=>passage.questions.map(([question,aliases],index)=>({id:passage.id+'/'+index,question,aliases,text:passage.text})));
function anchor(result,passage) {
    const proof = result?.evidence;
    const answer = result?.answer;
    if (result?.status!=='answered' || proof?.passageId!==passage.id || proof.text!==answer ||
        proof.source!==passage.source || !Number.isSafeInteger(proof.start) || !Number.isSafeInteger(proof.end) ||
        proof.start<0 || proof.end>passage.text.length || proof.start>=proof.end ||
        passage.text.slice(proof.start,proof.end)!==answer) return '';
    return answer;
}
function instrument(policy) {
    let focusedCalls = 0, readerCalls = 0, improvements = 0;
    const focusedReader = {answer(request,options) {focusedCalls++; return focused.answer(request,options);}};
    const reader = policy==='baseline' ? base : policy.startsWith('roberta-') ? {
        async answer(request,options) {
            const result = await roberta.answer(request,options);
            return result.status==='answered' && result.margin<Number(policy.split('-')[1])
                ? {status:'abstained',reason:'low-margin',margin:result.margin} : result;
        },
    } : createPassageReaderV2({reader:base,focusedReader,policy});
    return {
        async answer(request,options) {
            readerCalls++;
            const result = await reader.answer(request,options);
            if (result.strategy==='corroborated-window') improvements++;
            return result;
        },
        counts:()=>({readerCalls,focusedCalls,improvements}),
    };
}
function tallies(rows) {
    const positive = rows.filter(row=>row.positive), controls = rows.filter(row=>!row.positive);
    const mean = (subset,field)=>subset.length?100*subset.reduce((n,row)=>n+row[field],0)/subset.length:null;
    const times = rows.map(row=>row.ms).sort((a,b)=>a-b);
    const wrongPositive = positive.filter(row=>row.answered && !row.em).length;
    const wrongNegative = controls.filter(row=>row.answered).length;
    const positiveExact = positive.filter(row=>row.em).length;
    const total = key=>rows.reduce((n,row)=>n+row[key],0);
    return {positive:positive.length,controls:controls.length,positiveExact,positiveF1:mean(positive,'f1'),overallEM:mean(rows,'em'),
        overallF1:mean(rows,'f1'),wrongPositive,wrongNegative,unansweredPositive:positive.filter(row=>!row.answered).length,
        objective:positiveExact-2*wrongPositive-3*wrongNegative,readerCalls:total('readerCalls'),
        focusedCalls:total('focusedCalls'),corroborated:total('improvements'),verified:rows.filter(row=>row.answered).length,
        invalidSpans:rows.filter(row=>row.invalidSpan).length,medianMs:Math.round(times[Math.floor(times.length/2)]),
        p95Ms:Math.round(times[Math.min(times.length-1,Math.floor(times.length*.95))])};
}
function paired(baseRows,rows) {
    const count = predicate=>rows.filter((row,i)=>predicate(baseRows[i],row)).length;
    return {differentAnswers:count((a,b)=>a.key!==b.key),extraExact:count((a,b)=>b.em>a.em),lostExact:count((a,b)=>b.em<a.em),
        betterF1:count((a,b)=>b.f1>a.f1+1e-12),worseF1:count((a,b)=>a.f1>b.f1+1e-12)};
}
async function run(systems,firstTurn,cases=inputs) {
    const results = new Map(systems.map(policy=>[policy,[]]));
    for (const [index,item] of cases.entries()) {
        for (const policy of index%2?[...systems].reverse():systems) {
            const wrapped = instrument(policy), start = performance.now();
            const passage = {id:item.id,text:item.text,source:'Local supplied passage'};
            const result = await firstTurn({question:item.question,passage,wrapped,primingQuestion:item.primingQuestion});
            const answer = anchor(result,result.passage??passage), matched = exact(answer,item.aliases);
            results.get(policy).push({...matched,positive:Boolean(item.aliases.length),answered:Boolean(answer),key:sha(answer),
                invalidSpan:result?.status==='answered'&&!answer,priorVerified:Boolean(result?.priorVerified),
                ms:performance.now()-start,...wrapped.counts()});
        }
    }
    return results;
}
function summary(rows) {
    return Object.fromEntries([...rows].map(([policy,items])=>[policy,{...tallies(items),...paired(rows.get('baseline'),items)}]));
}
let output;
try {
    await base.answer({question:'Who drew the plan?',passages:[{id:'warmup',text:'Dana Mills drew the plan.',source:'Local'}]});
    const direct = await run(policies,({question,passage,wrapped})=>wrapped.answer({question,passages:[passage]}));
    const metrics = summary(direct);
    const winner = selected ?? policies.slice(1).sort((a,b)=>metrics[b].objective-metrics[a].objective ||
        metrics[a].wrongNegative+metrics[a].wrongPositive-metrics[b].wrongNegative-metrics[b].wrongPositive ||
        metrics[a].focusedCalls-metrics[b].focusedCalls)[0];
    output = {phase,modelSha256,robertaSha256:robertaAssets && sha(robertaAssets),node:process.version,selected:winner,cases:inputs.length,
        sampleSha256:sha(inputs.map(row=>row.id).join('\n')),metrics};
    if (values.host) {
        const host = resolve(values.host);
        const git = args=>execFileSync('git',['-C',host,...args],{encoding:'utf8'}).trim();
        if (git(['rev-parse','HEAD'])!==hostRelease || git(['status','--porcelain','--','docs','scripts/node-pipeline.mjs']))
            throw Error('Expected immutable host assets');
        globalThis.fetch = async ()=>{throw Error('No remote assets during evaluation');};
        const {createNodePipeline} = await import(pathToFileURL(resolve(host,'scripts/node-pipeline.mjs')));
        const hostTurn = async ({question,passage,wrapped,primingQuestion})=>{
            resources.passageQA = wrapped;
            const host = createNodePipeline({resources,readingText:passage.text});
            try {
                let priorVerified = false;
                if (primingQuestion) {
                    await host.handleTurn({id:1,text:primingQuestion,reader:'brainvss',spell:true},message=>{
                        if (typeof message.answer==='string') priorVerified = Boolean(message.sources?.length);
                    });
                }
                let event, trace;
                await host.handleTurn({id:primingQuestion?2:1,text:question,reader:'brainvss',spell:true},message=>{
                    if (message.stage===3) trace = JSON.parse(message.detail);
                    if (typeof message.answer==='string') event = message;
                });
                const observation = (Array.isArray(trace)?trace.at(-1):null)?.observation;
                const cite = observation?.value?.citations?.[0];
                const id = 'user-passage:sha256:'+sha(passage.text);
                if (observation?.tool!=='knowledge.verify-passage-answer' || observation.status!=='ok' || !observation.complete ||
                    observation.epistemic!=='observed' || !observation.usable || event?.answer!==observation.value.answer ||
                    cite?.id!==id || cite.text!==passage.text || cite.sourceType!=='user' ||
                    !event.sources?.some(proof=>proof.id===id && proof.text===passage.text &&
                        proof.start===cite.start && proof.end===cite.end)) return {status:'abstained',priorVerified};
                const original = {...passage,id,source:cite.source};
                return {status:'answered',answer:event.answer,passage:original,priorVerified,
                    evidence:{passageId:id,source:cite.source,start:cite.start,end:cite.end,text:event.answer}};
            } finally {await host.close();}
        };
        const hostRows = await run(['baseline',winner],hostTurn,values.noPrior?[]:inputs);
        if (!values.noPrior) output.firstTurnHost = {release:hostRelease,metrics:summary(hostRows)};
        if (values.noPrior) {
            if (phase!=='sealed') throw Error('Use the sealed prose for the no-prior diagnostic');
            const pairs = sealed.map(row=>({id:row.id,question:row.questions[0][0],aliases:row.questions[0][1],
                primingQuestion:row.questions.at(-1)[0],text:row.text}));
            const observed = await run(['baseline',winner],hostTurn,pairs);
            const usable = pairs.map((_,index)=>!observed.get('baseline')[index].priorVerified &&
                !observed.get(winner)[index].priorVerified);
            const noPriorRows = new Map([...observed].map(([mode,rows])=>[mode,rows.filter((_,i)=>usable[i])]));
            output.noPriorHost = {release:hostRelease,pairs:pairs.length,withoutVerifiedPrior:usable.filter(Boolean).length,
                metrics:summary(noPriorRows)};
        }
    }
} finally {
    await base.close();
    await focused.close();
    await roberta?.close();
    await resources.spellChecker?.close();
    await resources.factualStore?.close();
    for (const reader of resources.readers.values()) await reader.close?.();
}
const rendered = JSON.stringify(output,null,2)+'\n';
await writeFile(values.output,rendered);
process.stdout.write(rendered);
