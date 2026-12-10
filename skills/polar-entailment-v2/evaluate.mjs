import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {parseSop} from '../../lib/sop.mjs';
import {sha256} from '../../knowledge/sha256.mjs';
import {createPolarEntailment,openEntailmentModel} from '../polar-entailment/index.mjs';
import {sourceWindows} from '../polar-entailment/language.mjs';
import {createGeneralPolarReader,createReadingSource,openDeberta} from './index.mjs';
import {ortDigest} from './model.mjs';

const [newArchive,oldArchive,wasmPath,tokenizerModule,output]=process.argv.slice(2);
if(!output)throw Error('Usage: node evaluate.mjs V2_ZIP V1_ZIP ORT_WASM TOKENIZERS_MJS REPORT_JSON');
const [assets,oldAssets,wasm,{Tokenizer}]=await Promise.all([
    readFile(newArchive),readFile(oldArchive),readFile(wasmPath),import(pathToFileURL(resolve(tokenizerModule)))
]);
const start=performance.now();
const general=await openDeberta({assets,wasm,Tokenizer});
const coldMs=performance.now()-start;
const caption=await openEntailmentModel({assets:oldAssets,wasm,wasmSha256:ortDigest});
const grid=[.60,.70,.80,.85,.90,.95,.98];

async function load(name){
    const sop=await readFile(new URL(name,import.meta.url),'utf8');
    const {wires}=parseSop(sop);
    const groups=wires.filter(row=>row.type==='polar.source');
    const turns=wires.filter(row=>row.type==='polar.turn');
    for(const group of groups){
        group.turns=turns.filter(turn=>turn.source.$ref===group.id.$ref);
        if(!group.turns.length||group.turns.some(turn=>turn.answer!=='unknown'&&
            (!turn.evidence||!group.text.includes(turn.evidence))))throw Error('Malformed evaluation cohort');
    }
    return {digest:await sha256(sop),groups};
}
async function run(groups,makeReader,limit){
    const rows=[];
    for(const group of groups){
        const readingSource=createReadingSource();
        const source=await readingSource.set(group.text);
        const reader=makeReader(readingSource);
        for(const [i,turn] of group.turns.entries()){
            const start=performance.now();
            const result=await reader.answer({text:turn.question,sourceId:source.id,turn:i+1});
            const ms=performance.now()-start;
            const avail=result.proposition&&sourceWindows(source,result,limit).some(span=>span.text.includes(turn.evidence));
            const witnessed=result.evidence.some(span=>span.sourceId===source.id&&
                source.text.slice(span.start,span.end)===span.text&&span.text.includes(turn.evidence));
            rows.push({turn:turn.id.$ref,category:turn.category??'',gold:turn.answer,answer:result.answer,
                citationOk:result.answer===turn.answer&&result.answer!=='unknown'&&witnessed,
                proposition:result.proposition,
                matchedClaim:Boolean(result.proposition)&&comparableClaim(result.proposition)===comparableClaim(turn.proposition),
                available:turn.answer!=='unknown'&&Boolean(avail),
                evidence:result.evidence,ms});
        }
    }
    return rows;
}
function stats(rows){
    const emissions=rows.filter(row=>row.answer!=='unknown').length;
    const correct=rows.filter(row=>row.gold===row.answer).length;
    const cited=rows.filter(row=>row.citationOk).length;
    const unknown=rows.filter(row=>row.gold==='unknown'&&row.answer!=='unknown').length;
    const times=rows.map(row=>row.ms).sort((a,b)=>a-b);
    const p=quantile=>times[Math.floor((times.length-1)*quantile)];
    const polarity=Object.fromEntries(['yes','no','unknown'].map(label=>{
        const pool=rows.filter(row=>row.gold===label), trueCited=pool.filter(row=>row.citationOk).length;
        return [label,{total:pool.length,cited:trueCited,recall:trueCited/pool.length,
            predictions:Object.fromEntries(['yes','no','unknown'].map(answer=>[
                answer,pool.filter(row=>row.answer===answer).length
            ]))}];
    }));
    return {total:rows.length,emissions,correct,cited,precision:emissions?cited/emissions:null,
        polarity,unknown,converted:rows.filter(row=>row.proposition).length,
        matchedClaim:rows.filter(row=>row.matchedClaim).length,available:rows.filter(row=>row.available).length,medianMs:p(.5),p95Ms:p(.95)};
}
async function exactPremises(groups,model){
    const counts={yes:{},no:{}};
    for(const group of groups){
        for(const turn of group.turns.filter(turn=>turn.evidence)){
            const [score]=await model.classify([turn.evidence],turn.proposition);
            const label=score?Object.entries(score).sort(([,l],[,r])=>r-l)[0][0]:'unsupported';
            counts[turn.answer][label]=(counts[turn.answer][label]??0)+1;
        }
    }
    return counts;
}
function cachedModel(model){
    const cache=new Map();
    return {async classify(texts,claim,options){
        const key=JSON.stringify([texts,claim]);
        if(!cache.has(key))cache.set(key,await model.classify(texts,claim,options));
        return cache.get(key).slice();
    }};
}
function comparableClaim(claim){
    const irregular={went:'go',came:'come',made:'make',kept:'keep',became:'become',gave:'give',built:'build',
        sent:'send',began:'begin',took:'take',wrote:'write',had:'have',held:'hold',paid:'pay',fit:'fit'};
    if(!claim)return null;
    const normalized=claim.toLowerCase().replace(/[^a-z0-9 ]/gu,' ').replace(/ +/gu,' ').trim();
    function stem(word){
        if(irregular[word])return irregular[word];
        if(word.endsWith('ied')||word.endsWith('ies'))return word.slice(0,-3)+'y';
        if(word.endsWith('ed'))return word.slice(0,-2);
        if(word.endsWith('s'))return word.slice(0,-1);
        return word;
    }
    return normalized.replace(/\b(?:do|does|did) (?=\w+)/gu,'').split(' ').map(stem).join(' ');
}
const minimumRecall=row=>Math.min(row.polarity.yes.recall,row.polarity.no.recall);
const modes=['one','three','opposed'];
const generalReader=(model,mode,threshold)=>readingSource=>
    createGeneralPolarReader({readingSource,model,mode,threshold});
try{
    const development=await load('../polar-entailment/controls.sop');
    const developmentResults=[];
    const cache=cachedModel(general);
    for(const mode of modes){
        for(const threshold of grid){
            const rows=await run(development.groups,generalReader(cache,mode,threshold),mode==='one'?1:3);
            developmentResults.push({mode,threshold,...stats(rows)});
        }
    }
    const bestFirst=(a,b)=>minimumRecall(b)-minimumRecall(a)||b.cited-a.cited||b.precision-a.precision||b.threshold-a.threshold;
    const selected=developmentResults.filter(row=>row.precision>=.95&&
        row.polarity.yes.cited>=4&&row.polarity.no.cited>=4).sort((a,b)=>b.cited-a.cited||bestFirst(a,b))[0];
    const diagnostic=developmentResults.slice().sort(bestFirst)[0];
    console.info('Development choice',selected?.mode,selected?.threshold,'diagnostic',diagnostic.mode,diagnostic.threshold);

    const developmentBaselines={};
    for(const [name,reader] of Object.entries({
        exactLexical:readingSource=>createPolarEntailment({readingSource,mode:'lexical'}),
        captionV1:readingSource=>createPolarEntailment({readingSource,model:caption,threshold:1}),
        captionV1Diagnostic:readingSource=>createPolarEntailment({readingSource,model:caption,threshold:.60})
    }))developmentBaselines[name]=stats(await run(development.groups,reader,5));
    const sealed=await load('controls.sop');
    const versions={
        exactLexical:readingSource=>createPolarEntailment({readingSource,mode:'lexical'}),
        captionV1:readingSource=>createPolarEntailment({readingSource,model:caption,threshold:1}),
        captionV1Diagnostic:readingSource=>createPolarEntailment({readingSource,model:caption,threshold:.60}),
        selected:generalReader(general,selected?.mode??diagnostic.mode,selected?.threshold??1),
    };
    for(const mode of modes){
        const best=developmentResults.filter(row=>row.mode===mode).sort(bestFirst)[0];
        versions['diagnostic-'+mode]=generalReader(general,mode,best.threshold);
    }
    const test={};
    for(const [name,reader] of Object.entries(versions)){
        const rows=await run(sealed.groups,reader,name.endsWith('-one')||name==='selected'&&selected?.mode==='one'?1:
            name.startsWith('caption')||name==='exactLexical'?5:3);
        test[name]={...stats(rows),rows};
    }
    const selectedTest=test.selected;
    const gate=Boolean(selected&&selectedTest.cited>=36&&selectedTest.precision>=.95&&minimumRecall(selectedTest)>=.65&&
        selectedTest.unknown<=1&&assets.length<=80*1024*1024&&selectedTest.p95Ms<=250);
    const report={freshDigest:sealed.digest,developmentDigest:development.digest,coldMs,
        assetBytes:assets.length,wasmBytes:wasm.length,developmentResults,developmentBaselines,selected,diagnostic,
        goldPremise:{development:{general:await exactPremises(development.groups,general),
            caption:await exactPremises(development.groups,caption)},
        test:{general:await exactPremises(sealed.groups,general),caption:await exactPremises(sealed.groups,caption)}},
        test,gate};
    await writeFile(output,JSON.stringify(report,null,2)+'\n');
    console.info(JSON.stringify({...report,developmentResults:undefined,
        test:Object.fromEntries(Object.entries(test).map(([name,{rows,...rest}])=>[name,rest]))},null,2));
}finally{
    await general.close();
    await caption.close();
}
