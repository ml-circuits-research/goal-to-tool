import {zipSync, unzipSync} from 'fflate';
import {env,InferenceSession,Tensor} from '../passage-qa/vendor/ort.mjs';
import {wordPiece} from '../passage-qa/tokenizer.mjs';
import {sha256} from '../../knowledge/sha256.mjs';

const archiveNames=['model.int8.onnx','vocab.txt','training.json'];
const labels=['entailment','neutral','contradiction'];
const maximumTokens=112;
const decoder=new TextDecoder('utf-8',{fatal:true});

export function packEntailmentFiles(files) {
    if(archiveNames.some(name=>!(files[name] instanceof Uint8Array)))throw Error('Incomplete entailment archive files');
    return zipSync(Object.fromEntries(archiveNames.map(name=>[name,files[name]])),{mtime:new Date(2000,0,1)});
}

export async function openEntailmentModel({assets,wasm,wasmSha256}={}) {
    const bytes=assets instanceof ArrayBuffer?new Uint8Array(assets):assets;
    if(!(bytes instanceof Uint8Array)||bytes.length>8*1024*1024)
        throw TypeError('Expected a bounded entailment asset ZIP');
    let expanded=0;
    const found=new Set();
    const files=unzipSync(bytes,{filter(entry){
        expanded+=entry.originalSize;
        if(expanded>9*1024*1024||!archiveNames.includes(entry.name)||found.has(entry.name))
            throw Error('Unexpected entailment archive entry');
        found.add(entry.name);
        return true;
    }});
    if(found.size!==archiveNames.length)throw Error('Missing entailment asset');
    const wasmBytes=wasm instanceof ArrayBuffer?new Uint8Array(wasm):wasm;
    if(!(wasmBytes instanceof Uint8Array)||wasmBytes.length>16*1024*1024||
        typeof wasmSha256!=='string'||await sha256(wasmBytes)!==wasmSha256)
        throw Error('Expected the separately pinned ONNX Runtime WASM binary');
    const tokenize=wordPiece(decoder.decode(files['vocab.txt']));
    const metadata=JSON.parse(decoder.decode(files['training.json']));
    env.wasm.numThreads=1;
    env.wasm.proxy=false;
    env.wasm.wasmBinary=wasmBytes;
    const session=await InferenceSession.create(files['model.int8.onnx'],{executionProviders:['wasm']});
    let closed=false,pending=Promise.resolve();

    async function classify(premises,hypothesis,{signal}={}) {
        if(closed)throw Error('The entailment classifier is closed');
        signal?.throwIfAborted();
        if(!Array.isArray(premises)||premises.length>8||typeof hypothesis!=='string'||hypothesis.length>400)
            throw TypeError('Expected one bounded batch of premise-hypothesis pairs');
        const hyp=tokenize.pieces(hypothesis).map(piece=>piece.id);
        const pairs=premises.map(premise=>{
            if(typeof premise!=='string'||premise.length>680)throw TypeError('Oversized entailment premise');
            const tokens=tokenize.pieces(premise).map(piece=>piece.id);
            return {tokens,pair:[101,...tokens,102,...hyp,102]};
        });
        const eligible=pairs.map((pair,index)=>({...pair,index})).filter(row=>row.pair.length<=maximumTokens);
        const results=pairs.map(()=>null);
        if(!eligible.length)return results;
        const width=Math.max(...eligible.map(row=>row.pair.length)),dims=[eligible.length,width];
        const ids=new BigInt64Array(width*eligible.length),mask=ids.slice(),segments=ids.slice();
        for(const [index,row] of eligible.entries()){
            const at=index*width;
            ids.set(row.pair.map(BigInt),at);
            mask.fill(1n,at,at+row.pair.length);
            segments.fill(1n,at+row.tokens.length+2,at+row.pair.length);
        }
        const inputs={input_ids:new Tensor('int64',ids,dims),attention_mask:new Tensor('int64',mask,dims),
            token_type_ids:new Tensor('int64',segments,dims)};
        const run=()=>session.run(inputs);
        const job=pending.then(run,run);
        pending=job.catch(()=>{});
        const {logits}=await job;
        signal?.throwIfAborted();
        for(const [index,row] of eligible.entries()){
            const values=Array.from(logits.data.slice(3*index,3*index+3));
            if(values.length!==3||values.some(value=>!Number.isFinite(value)))throw Error('Bad entailment output');
            const max=Math.max(...values),mass=values.map(value=>Math.exp(value-max));
            results[row.index]=Object.fromEntries(mass.map((value,i)=>[labels[i],value/mass.reduce((a,b)=>a+b,0)]));
        }
        return results;
    }
    return {classify,metadata:Object.freeze(metadata),async close(){closed=true;await pending;await session.release();}};
}
