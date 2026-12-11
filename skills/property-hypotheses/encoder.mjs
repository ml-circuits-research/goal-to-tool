import {env,InferenceSession,Tensor} from '../passage-qa/vendor/ort.mjs';
import {wordPiece} from '../passage-qa/tokenizer.mjs';
import {hashes as passageAssets} from '../passage-qa/assets.mjs';
import {sha256} from '../../knowledge/sha256.mjs';

export const modelRevision='1110a243fdf4706b3f48f1d95db1a4f5529b4d41';
export const modelDigests={
    float:'6fd5d72fe4589f189f8ebc006442dbb529bb7ce38f8082112682524616046452',
    int8:'4278337fd0ff3c68bfb6291042cad8ab363e1d9fbc43dcb499fe91c871902474',
};
export const embeddingWidth=384;
const maxPieces=254;

export async function openPropertyEncoder({model,vocab,wasm,variant='int8'}={}){
    const expected=[modelDigests[variant],passageAssets['vocab.txt'],passageAssets['ort.wasm']];
    if(!expected[0]||[model,vocab,wasm].some(bytes=>!(bytes instanceof Uint8Array)||bytes.byteLength>100e6))
        throw new TypeError('Expected pinned local model, vocabulary and runtime bytes');
    const actual=await Promise.all([model,vocab,wasm].map(sha256));
    if(actual.some((hash,index)=>hash!==expected[index]))throw Error('Property encoder asset digest mismatch');
    const tokenize=wordPiece(new TextDecoder('utf-8',{fatal:true}).decode(vocab));
    env.wasm.numThreads=1;
    env.wasm.proxy=false;
    env.wasm.wasmBinary=wasm;
    const session=await InferenceSession.create(model,{executionProviders:['wasm']});
    let closed=false;
    let pending=Promise.resolve();
    function encode(texts,{signal}={}){
        if(closed)throw Error('Property encoder is closed');
        if(!Array.isArray(texts)||!texts.length||texts.length>32||
            texts.some(text=>typeof text!=='string'||!text.trim()||text.length>4096))
            throw new TypeError('Expected a bounded batch of nonempty encoder input');
        const chunked=texts.flatMap((text,owner)=>{
            const pieces=tokenize.pieces(text).map(piece=>piece.id);
            const results=[];
            for(let pos=0;pos<Math.max(1,pieces.length);pos+=maxPieces)
                results.push({owner,tokens:[tokenize.special.CLS,...pieces.slice(pos,pos+maxPieces),tokenize.special.SEP]});
            return results;
        });
        const run=pending.then(async()=>{
            signal?.throwIfAborted();
            const vectors=[];
            for(let start=0;start<chunked.length;start+=32){
                const entries=chunked.slice(start,start+32);
                const width=Math.max(...entries.map(row=>row.tokens.length));
                const dims=[entries.length,width];
                const ids=new BigInt64Array(entries.length*width), mask=new BigInt64Array(ids.length);
                for(const [index,{tokens}] of entries.entries()){
                    ids.set(tokens.map(BigInt),index*width);
                    mask.fill(1n,index*width,index*width+tokens.length);
                }
                const feeds={input_ids:new Tensor('int64',ids,dims),attention_mask:new Tensor('int64',mask,dims)};
                if(session.inputNames.includes('token_type_ids'))
                    feeds.token_type_ids=new Tensor('int64',new BigInt64Array(ids.length),dims);
                const output=(await session.run(feeds)).last_hidden_state;
                signal?.throwIfAborted();
                if(!output||output.dims.join(',')!==[...dims,embeddingWidth].join(','))throw Error('Unexpected encoder output shape');
                for(const [index,{owner,tokens}] of entries.entries()){
                    const vector=new Float32Array(embeddingWidth);
                    for(let pos=0;pos<tokens.length;pos++){
                        const base=(index*width+pos)*embeddingWidth;
                        for(let dim=0;dim<embeddingWidth;dim++)vector[dim]+=output.data[base+dim];
                    }
                    const length=Math.hypot(...vector);
                    if(!Number.isFinite(length)||length===0)throw Error('Invalid encoder vector');
                    for(let dim=0;dim<embeddingWidth;dim++)vector[dim]/=length;
                    vectors.push({owner,vector});
                }
            }
            return vectors;
        });
        pending=run.catch(()=>{});
        return run;
    }
    return {encode,revision:modelRevision,tokenIds:text=>tokenize.pieces(text).map(piece=>piece.id),
        async close(){if(closed)return;closed=true;await pending;await session.release();}};
}
