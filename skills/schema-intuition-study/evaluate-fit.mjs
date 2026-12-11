import {readFile,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {parseSop} from '../../lib/sop.mjs';
import {auditOne} from './audit.mjs';
import {confirmationManifest,digest} from './confirmation.mjs';
import {loadStudy,pools,fullPool} from './dataset.mjs';
import {chooseUnmasked} from './unmasked.mjs';
import {frozenConfirmation,lexicalScore,loadRankers,parameterCount,score} from './ranker.mjs';

const zero={top1:0,top5:0,top12:0,reciprocalRank:0};
const methods=['lexical','linear','mlp'];
const summarize=samples=>{
    const sorted=samples.slice().sort((a,b)=>a-b);
    return {p50:sorted[Math.floor(sorted.length*0.5)],p95:sorted[Math.floor(sorted.length*0.95)]};
};
export async function evaluateFit({database,confirmation,archive,freeze,output,wordnet}){
    const manifest=await readFile(confirmation,'utf8');
    const weights=await readFile(archive);
    const frozen=parseSop(await readFile(freeze,'utf8')).wires[0];
    const fileDigest=digest(weights);
    if(frozen?.type!=='study.model-freeze'||frozen.weights_digest!==fileDigest||
        frozen.confirmation_digest!==frozenConfirmation||digest(manifest)!==(wordnet?frozen.unmasked_digest:frozenConfirmation))throw Error('Unfrozen confirmation or model package');
    const fitted=loadRankers(weights);
    const study=loadStudy(database);
    try{
        const {selected,text}=wordnet?chooseUnmasked(study,await readFile(wordnet)):confirmationManifest(study);
        if(text!==manifest||fitted.sourceRelease!==study.store.metadata.release)throw Error('Confirmation manifest replay differs');
        const totals={tasks:0,originMissing:0,candidateEmpty:0,oracle:0,typed:0,proposed:0,eligible:0,verified:0,unknown:0};
        const metrics=Object.fromEntries(methods.map(method=>[method,{...zero,gains:0,losses:0}]));
        const durations=Object.fromEntries(methods.map(method=>[method,[]]));
        const cases=[], cohort={};
        const completeStarted=performance.now();
        for(const query of selected){
            const pool=wordnet?fullPool(study,query):pools(study,query,{stableKindCount:true});
            const candidates=wordnet?pool.candidates:pool.masked;
            const complete=wordnet?pool.complete:pool.maskedComplete;
            const orderings={};
            for(const method of methods){
                const started=performance.now();
                orderings[method]=candidates.map((row,index)=>({id:row.id,index,value:method==='lexical'?
                    (wordnet?row.score:lexicalScore(row.features)):score(fitted.models[method],row.features)}))
                    .sort((a,b)=>b.value-a.value||a.index-b.index).map(row=>row.id);
                durations[method].push(performance.now()-started);
            }
            const result=await auditOne(study,query,candidates.map(row=>row.id),{orderings,metadata:candidates});
            const {measured,proposed,eligible,verified,unknown,plansComplete}=result;
            const summary=cohort[query.variant??query.form]??={count:0,originMissing:0,oracle:0,lexical:0,linear:0,mlp:0};
            const originMissing=Number(!candidates.some(row=>row.id===query.target.id));
            const typed=Number(Boolean(query.requestedType));
            summary.count++;
            summary.originMissing+=originMissing;
            summary.oracle+=Number(verified>0);
            totals.tasks++;
            totals.originMissing+=originMissing;
            totals.candidateEmpty+=Number(!candidates.length);
            totals.oracle+=Number(verified>0);
            totals.typed+=typed;
            for(const [key,value] of Object.entries({proposed,eligible,verified,unknown}))totals[key]+=value;
            for(const method of methods){
                const outcome=measured?.[method]??zero;
                summary[method]+=outcome.top1;
                for(const key of Object.keys(zero))metrics[method][key]+=outcome[key];
                metrics[method].gains+=Number(outcome.top1===1&&measured?.lexical?.top1===0);
                metrics[method].losses+=Number(outcome.top1===0&&measured?.lexical?.top1===1);
            }
            cases.push({key:query.key,group:query.group,form:query.variant??query.form,typed,originMissing,
                proposed,eligible,verified,unknown,plansComplete,complete,measured:measured??null});
            if(cases.length%100===0)console.error('Checked '+cases.length+' confirmation groups');
        }
        const elapsedMs=performance.now()-completeStarted;
        for(const row of Object.values(metrics))row.reciprocalRank/=totals.tasks;
        const report={release:study.store.metadata.release,modelDigest:fileDigest,confirmationDigest:digest(manifest),condition:wordnet?'unmasked-wordnet':'masked',
            totals,metrics,cohort,parameters:{linear:parameterCount(0),mlp:parameterCount(32)},
            elapsedMs,rankingMs:Object.fromEntries(Object.entries(durations).map(([key,values])=>[key,summarize(values)])),cases};
        await writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
        const {cases:_,...summary}=report;
        console.log(JSON.stringify(summary,null,2));
        return report;
    }finally{study.store.close();}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    const [database,confirmation,archive,freeze,output,wordnet]=process.argv.slice(2);
    if(!database||!confirmation||!archive||!freeze||!output)
        throw Error('Usage: node evaluate-fit.mjs PROPERTY_SQLITE CONFIRMATION_JSON MODELS_ZIP MODEL_FREEZE_SOP OUTPUT_JSON [WORDNET_ZIP]');
    await evaluateFit({database,confirmation,archive,freeze,output,wordnet});
}
