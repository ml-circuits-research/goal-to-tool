import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {score,normalize} = await import(pathToFileURL(resolve('nlu-demo/benchmarks/coqa/score.mjs')));
const root='tmp/evidence-window-transfer/';
const sha=input=>createHash('sha256').update(input).digest('hex');
const bytes=await readFile(root+'predictions-frozen.json');
if (!process.argv[2] || process.argv[2]!==sha(bytes)) throw Error('Expected frozen prediction SHA-256');
const frozen=JSON.parse(bytes);
const turnBytes=await readFile('tmp/source-proposition-transfer/round9-turns.json');
if (sha(turnBytes)!==frozen.inputs['round9-turns.json']) throw Error('Mismatched baseline');
const baseline=JSON.parse(turnBytes);
const refBytes=await readFile('/tmp/coqa-release/dev.json');
if (sha(refBytes)!=='dfa367a9733ce53222918d0231d9b3bedc2b8ee831a2845f62dfc70701f2540a') throw Error('Unexpected CoQA revision');
const corpus = new Map(JSON.parse(refBytes).data.map(row=>[row.id,row]));
const cases = [];
for (const [index,turn] of baseline.entries()) {
    const prediction=frozen.rows[index], doc=corpus.get(turn.id), i=turn.turn-1;
    if (prediction.key!==turn.key || turn.text!==doc.questions[i].input_text) throw Error('Unaligned turn '+turn.key);
    const refs=[doc.answers,...Object.values(doc.additional_answers)].map(group=>{
        if (group[i].turn_id!==turn.turn) throw Error('Unaligned reference');
        return group[i].input_text;
    });
    const comparison={key:turn.key,status:prediction.status,proposed:Boolean(prediction.proposal),
        baseline:score(turn.answer,refs),shadow:score(prediction.proposal?.text??turn.answer,refs)};
    if (prediction.proposal) {
        const span=prediction.proposal;
        if (doc.story.slice(span.start,span.end)!==span.text) throw Error('Span does not match the story');
        Object.assign(comparison,{question:turn.text,answer:span.text,refs,old:turn.answer,span,
            excerpt:doc.story.slice(Math.max(0,span.start-220),span.end+220),
            exactAny:refs.some(ref=>normalize(ref)===normalize(span.text)),
            prior:baseline.slice(0,index).filter(row=>row.id===turn.id).slice(-3).map(row=>({question:row.text,answer:row.answer,verified:row.verified.length}))});
    }
    cases.push(comparison);
}
const means = rows=>Object.fromEntries(['baseline','shadow'].map(arm=>[arm,Object.fromEntries(['em','f1'].map(key=>
    [key,100*rows.reduce((total,row)=>total+row[arm][key],0)/rows.length]))]));
const proposals = cases.filter(row=>row.proposed);
const ends = frozen.rows.filter(row=>Number.isFinite(row.ms)).map(row=>row.ms).sort((a,b)=>a-b);
const stats={all:means(cases),proposed:proposals.length,...(proposals.length && {changedScores:means(proposals)}),
    exactAny:proposals.filter(row=>row.exactAny).length,noOverlap:proposals.filter(row=>!row.shadow.f1).length,
    latencyMs:{p50:ends[Math.ceil(.5*ends.length)-1],p95:ends[Math.ceil(.95*ends.length)-1],max:ends.at(-1)}};
await writeFile(root+'scored.json',JSON.stringify({stats,cases},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(stats));
