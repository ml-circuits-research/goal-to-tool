import {unzipSync} from 'fflate';
import {env,InferenceSession,Tensor} from '../passage-qa/vendor/ort.mjs';
import {sha256} from '../../knowledge/sha256.mjs';

export const modelInputs = Object.freeze({
    'model.onnx':'3fac2500c45c75af42c7711de0d1b93d59577456100208be0dc1f9e8811946b6',
    'tokenizer.json':'a86f883318afa11c8c10466f1bf4efaeb6ded28a52cbe57217a8fa0d0a2a87df'
});
export const ortDigest='71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4';
const labels=['contradiction','entailment','neutral'];

function unpack(bytes){
    if(!(bytes instanceof Uint8Array)||bytes.length>100_000_000)throw Error('Expected a bounded model archive');
    const entries=new Set();
    return unzipSync(bytes,{filter(row){
        if(!Object.hasOwn(modelInputs,row.name)||entries.has(row.name)||row.originalSize>90_000_000)
            throw Error('Unexpected archive entry');
        entries.add(row.name);
        return true;
    }});
}

export async function openDeberta({assets,wasm,Tokenizer}={}){
    const files=unpack(assets);
    if(typeof Tokenizer!=='function'||!(wasm instanceof Uint8Array)||wasm.length>12_000_000)
        throw Error('Expected Tokenizers.js and the pinned runtime binary');
    const checks=await Promise.all([sha256(wasm),...Object.keys(modelInputs).map(name=>{
        if(!files[name])throw Error('Missing ONNX or tokenizer');
        return sha256(files[name]);
    })]);
    if(checks.some((digest,i)=>digest!==[ortDigest,...Object.values(modelInputs)][i]))
        throw Error('An asset did not match the pinned checksum');
    const tokenizer=new Tokenizer(JSON.parse(new TextDecoder().decode(files['tokenizer.json'])),{});
    env.wasm.numThreads=1;
    env.wasm.proxy=false;
    env.wasm.wasmBinary=wasm;
    const session=await InferenceSession.create(files['model.onnx'],{executionProviders:['wasm']});
    let pending=Promise.resolve(),closed=false;

    async function classify(premises,hypothesis,{signal}={}){
        if(closed)throw Error('The NLI session is closed');
        if(!Array.isArray(premises)||premises.length>3||typeof hypothesis!=='string'||hypothesis.length>400)
            throw TypeError('Expected at most three bounded premise-hypothesis pairs');
        signal?.throwIfAborted();
        const rows=premises.map((premise,index)=>{
            if(typeof premise!=='string'||premise.length>680)throw TypeError('Oversized premise');
            return {index,ids:tokenizer.encode(premise,{text_pair:hypothesis}).ids};
        }).filter(row=>row.ids.length<=128);
        const result=premises.map(()=>null);
        if(!rows.length)return result;
        const width=Math.max(...rows.map(row=>row.ids.length)),dims=[rows.length,width];
        const ids=new BigInt64Array(rows.length*width),mask=new BigInt64Array(ids.length);
        for(const [index,row] of rows.entries()){
            ids.set(row.ids.map(BigInt),index*width);
            mask.fill(1n,index*width,index*width+row.ids.length);
        }
        const inputs={input_ids:new Tensor('int64',ids,dims),attention_mask:new Tensor('int64',mask,dims)};
        const run=()=>session.run(inputs);
        const job=pending.then(run,run);
        pending=job.catch(()=>{});
        const {logits}=await job;
        signal?.throwIfAborted();
        for(const [index,row] of rows.entries()){
            const logitsForRow=Array.from(logits.data.slice(index*3,index*3+3));
            if(logitsForRow.length!==3||logitsForRow.some(value=>!Number.isFinite(value)))
                throw Error('Invalid DeBERTa output');
            const max=Math.max(...logitsForRow),masses=logitsForRow.map(value=>Math.exp(value-max));
            const total=masses.reduce((sum,mass)=>sum+mass,0);
            result[row.index]=Object.fromEntries(labels.map((label,i)=>[label,masses[i]/total]));
        }
        return result;
    }
    return {classify,async close(){closed=true;await pending;await session.release();}};
}
