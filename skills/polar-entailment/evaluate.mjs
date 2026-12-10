import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseSop} from '../../lib/sop.mjs';
import {sha256} from '../../knowledge/sha256.mjs';
import {createConversationReader,loadConversationReaderZip} from '../conversation-reader/index.mjs';
import {sourceWindows} from './language.mjs';
import {createReadingSource,createPolarEntailment,openEntailmentModel} from './index.mjs';

const [assetsPath,wasmPath,hostPath,outputPath]=process.argv.slice(2);
if(!outputPath)throw Error('Usage: node evaluate.mjs MODEL_ZIP SHARED_ORT_WASM HOST_CHECKOUT OUT_JSON');
const controls=await readFile(new URL('controls.sop',import.meta.url),'utf8');
const {wires}=parseSop(controls);
const sources=wires.filter(row=>row.type==='polar.source');
const questions=wires.filter(row=>row.type==='polar.turn');
const assets=await readFile(assetsPath);
const model=await openEntailmentModel({assets,wasm:await readFile(wasmPath),
    wasmSha256:'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4'});
const pilotAssets=await readFile(new URL('../conversation-reader/conversation-reader.zip',import.meta.url));
const pilot=await loadConversationReaderZip(pilotAssets);
const {createNodePipeline}=await import(pathToFileURL(resolve(hostPath,'scripts/node-pipeline.mjs')));
const resources={readers:new Map()};
const grid=[.60,.70,.80,.85,.90,.95,.98];
const untouched=(scope,span)=>span?.sourceId===scope.id&&Number.isInteger(span.start)&&
    Number.isInteger(span.end)&&scope.text.slice(span.start,span.end)===span.text;
const normalize=text=>text?.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function judge(row){
    const {result,question,source}=row;
    const emission=result.answer!=='unknown';
    const goodSpan=emission&&result.evidence.some(span=>untouched(source,span)&&span.text.includes(question.evidence));
    return {
        emission,
        correct:result.answer===question.answer,
        cited:emission&&result.answer===question.answer&&goodSpan,
        falseOnUnknown:emission&&question.answer==='unknown',
        converted:normalize(result.proposition)===normalize(question.proposition),
        available:question.answer!=='unknown'&&row.available,
    };
}
function stats(rows){
    const judgments=rows.map(judge);
    const counts=key=>judgments.filter(row=>row[key]).length;
    const timings=rows.map(row=>row.ms).sort((a,b)=>a-b);
    const at=p=>timings.at(Math.floor((timings.length-1)*p));
    const answerable=rows.filter(row=>row.question.answer!=='unknown').length;
    return {total:rows.length,answerable,emissions:counts('emission'),correct:counts('correct'),
        citedCorrect:counts('cited'),precision:counts('emission')?counts('cited')/counts('emission'):null,
        coverage:counts('cited')/answerable,abstained:rows.length-counts('emission'),
        falseOnUnknown:counts('falseOnUnknown'),converted:counts('converted'),available:counts('available'),
        warmMedianMs:at(.5),warmP95Ms:at(.95),byGold:Object.fromEntries(['yes','no','unknown'].map(label=>[
            label,Object.fromEntries(['yes','no','unknown'].map(answer=>[
                answer,rows.filter(row=>row.question.answer===label&&row.result.answer===answer).length
            ]))
        ]))};
}
async function releases(groups){
    const result=[];
    for(const group of groups){
        const host=createNodePipeline({resources,readingText:group.text});
        try{
            for(const question of questions.filter(row=>row.source.$ref===group.id.$ref)){
                const messages=[];
                const start=performance.now();
                await host.handleTurn({id:question.id.$ref,text:question.question,reader:'brainvss',spell:true},
                    message=>messages.push(message));
                const reply=messages.findLast(message=>message.answer);
                const parsed=messages.findLast(message=>message.stage===1);
                const syntax=/· 1 syntax circuit/u.test(parsed?.summary??'')?[parsed.detail]:undefined;
                const answer=/^\s*(yes|no)(?:[.!,:;]|\s*$)/iu.exec(reply?.answer??'')?.[1].toLowerCase()??'unknown';
                result.push({question,group,syntax,ms:performance.now()-start,
                    result:{answer,evidence:reply?.sources??[],text:reply?.answer,failed:reply?.failed??false}});
            }
        }finally{await host.close();}
    }
    return result;
}
async function experiment(rows,create){
    const outputs=[];
    let activeReader,source,store,turn=0;
    for(const row of rows){
        if(!source||row.group.id.$ref!==turn.group){
            store=createReadingSource();
            source=await store.set(row.group.text);
            activeReader=create(store);
            turn={group:row.group.id.$ref,index:0};
        }
        const start=performance.now();
        const result=await activeReader.answer({text:row.question.question,syntax:row.syntax,
            sourceId:source.id,turn:++turn.index});
        const ms=performance.now()-start;
        const available=result.proposition&&sourceWindows(source,result).some(span=>span.text.includes(row.question.evidence));
        outputs.push({...row,source,result,ms,available});
    }
    return outputs;
}
const attempt=(rows,threshold,mode='rerank')=>experiment(rows,readingSource=>
    createPolarEntailment({readingSource,model,threshold,mode}));
try{
    const calibrationRows=await releases(sources.filter(row=>row.split==='calibration'));
    const calibration=[];
    for(const threshold of grid)
        calibration.push({threshold,...stats(await attempt(calibrationRows,threshold))});
    const qualified=calibration.filter(row=>row.precision>=.95)
        .sort((left,right)=>right.correct-left.correct||right.citedCorrect-left.citedCorrect||right.threshold-left.threshold)[0];
    const threshold=qualified?.threshold??1;
    const testRows=await releases(sources.filter(row=>row.split==='test'));
    const methods={
        priorLexical:await experiment(testRows,readingSource=>createConversationReader({readingSource})),
        priorLearned:await experiment(testRows,readingSource=>createConversationReader({readingSource,model:pilot})),
        exactLexical:await attempt(testRows,threshold,'lexical'),
        topOne:await attempt(testRows,threshold,'top-one'),
        rerank:await attempt(testRows,threshold),
        ...(threshold===1?{diagnosticTopOne:await attempt(testRows,.60,'top-one'),
            diagnosticRerank:await attempt(testRows,.60)}:{})
    };
    const hostScopes=new Map();
    for(const group of sources){
        const store=createReadingSource();
        hostScopes.set(group.id.$ref,await store.set(group.text));
    }
    methods.releasedHost=testRows.map(row=>({...row,source:hostScopes.get(row.group.id.$ref)}));
    const test=Object.fromEntries(Object.entries(methods).map(([name,rows])=>[name,stats(rows)]));
    const hostOutcomes={
        engineErrors:testRows.filter(row=>row.result.failed).length,
        nonpolarWithSources:testRows.filter(row=>row.result.answer==='unknown'&&row.result.evidence.length).length,
    };
    const candidate=test.rerank;
    const baseline=Math.max(test.releasedHost.correct,test.priorLearned.correct,
        test.priorLexical.correct,test.exactLexical.correct);
    const gate=threshold!==1&&candidate.emissions>=40&&candidate.precision>=.95&&
        candidate.coverage>=.70&&candidate.falseOnUnknown<=1&&(candidate.correct-baseline)/candidate.total>=.10&&
        candidate.warmMedianMs<=100&&assets.length<8*1024*1024;
    const examples=Object.fromEntries(Object.entries(methods).map(([name,rows])=>[name,rows
        .filter(row=>row.result.answer!==row.question.answer||judge(row).emission&&!judge(row).cited)
        .map(row=>({turn:row.question.id.$ref,...row.result}))]));
    const report={controlsSha256:await sha256(controls),assetsSha256:await sha256(assets),bytes:assets.length,
        model:model.metadata,threshold,calibration,test,hostOutcomes,gate,examples};
    await writeFile(outputPath,JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({...report,examples:undefined},null,2));
}finally{await model.close();}
