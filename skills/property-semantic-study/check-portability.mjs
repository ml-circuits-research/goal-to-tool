import {stat,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {unzipSync} from 'fflate';
import {embeddingWidth,openPropertyEncoder} from '../property-hypotheses/encoder.mjs';
import {openPropertyVectors} from '../property-hypotheses/vector-index.mjs';

const [dir,referencePath,qaAssets,variant,output]=process.argv.slice(2);
if(!output||!['float','int8','int8-packed'].includes(variant))throw Error(
    'Usage: node check-portability.mjs DIR PRIOR_RANKINGS QA_ASSETS float|int8|int8-packed OUTPUT');
const packed=variant==='int8-packed';
const {rows,cases,revision,records,confirmationCount}=JSON.parse(await readFile(join(dir,'parity.json'),'utf8'));
const reference=JSON.parse(await readFile(referencePath,'utf8'));
const rankings=new Map(reference.queries.map(row=>[row.id+'/'+row.variant,row.candidates.map(id=>records[id])]));
const baselineBytes=await readFile(join(dir,'reference.f32'));
const baseline=new Float32Array(baselineBytes.buffer,baselineBytes.byteOffset,baselineBytes.length/4);
const when=()=>performance.now();
const start=when();
const modelPath=join(dir,variant==='float'?'model.onnx':'model_qint8_arm64.onnx');
const sourcePath=join(dir,packed?'source.i8':'source.f32'),scalePath=join(dir,'source-scales.f32');
const [model,source,scales,qa]=await Promise.all([readFile(modelPath),readFile(sourcePath),
    packed?readFile(scalePath):undefined,readFile(qaAssets)]);
const {['ort.wasm']:wasm,['vocab.txt']:vocab}=unzipSync(qa,{filter:entry=>['ort.wasm','vocab.txt'].includes(entry.name)});
const readMs=when()-start;
const initialized=when();
const vectors=openPropertyVectors({rows,bytes:source,scales,revision});
const encoder=await openPropertyEncoder({model,vocab,wasm,variant:variant==='float'?'float':'int8'});
const initMs=when()-initialized;
const size=await stat(modelPath);
const timing={query:[],rank:[]};
const cells={};
const fullCaseCount={generated:confirmationCount,literal:confirmationCount};
const summary=samples=>{
    const sorted=[...samples].sort((a,b)=>a-b);
    return {p50:sorted[Math.floor(sorted.length*.50)],p95:sorted[Math.floor(sorted.length*.95)],min:sorted[0]};
};
const cosine=[], resultRows=[];
try{
    for(const [index,test] of cases.entries()){
        const row=cells[test.variant]??={requests:fullCaseCount[test.variant],executed:0,tokensEqual:0,top1Same:0,top12Same:0,top12Overlap:0,
            origin:[0,0,0],baselineOrigin:[0,0,0]};
        row.executed++;
        row.tokensEqual+=Number(encoder.tokenIds(test.text).join(',')===test.tokens.join(','));
        const encodedAt=when();
        const [{vector}]=await encoder.encode([test.text]);
        timing.query.push(when()-encodedAt);
        cosine.push(vector.reduce((sum,value,dim)=>sum+value*baseline[index*embeddingWidth+dim],0));
        const rankedAt=when();
        const ranked=vectors.rank(vector).map(candidate=>candidate.id);
        timing.rank.push(when()-rankedAt);
        const expected=rankings.get(test.id+'/'+test.variant);
        const comparable=new Set(expected);
        row.top1Same+=Number(ranked[0]===expected[0]);
        row.top12Same+=Number(ranked.join(',')===expected.join(','));
        row.top12Overlap+=ranked.filter(id=>comparable.has(id)).length;
        const origin=ranked.indexOf(test.origin),previous=expected.indexOf(test.origin);
        [1,5,12].forEach((k,i)=>{
            row.origin[i]+=Number(origin>=0&&origin<k);
            row.baselineOrigin[i]+=Number(previous>=0&&previous<k);
        });
        resultRows.push({id:test.id,variant:test.variant,ranked});
    }
    const report={variant,revision,properties:vectors.propertyCount,bytes:{model:size.size,vector:source.byteLength+(scales?.byteLength??0),wasm:wasm.byteLength},
        readMs,initMs,firstMs:timing.query[0]+timing.rank[0],warmMs:{query:summary(timing.query.slice(1)),rank:summary(timing.rank.slice(1))},
        cosine:{...summary(cosine),mean:cosine.reduce((x,y)=>x+y,0)/cosine.length},cells};
    for(const row of Object.values(cells))row.top12Overlap/=row.executed;
    await writeFile(output,JSON.stringify({...report,results:resultRows},null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify(report,null,2));
}finally{await encoder.close();}
