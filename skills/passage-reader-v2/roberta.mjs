import {unzipSync} from 'fflate';
import {env,InferenceSession,Tensor} from '../passage-qa/vendor/ort.mjs';
import {sha256} from '../../knowledge/sha256.mjs';
import {byteBpe} from './tokenizer.mjs';
import {hashes} from './roberta-assets.mjs';

const width = 384, overlap = 100, maxWindows = 12, batchSize = 4;
const answerLimit = 26;
const decode = new TextDecoder('utf-8',{fatal:true});
const abstain = (reason,margin)=>({status:'abstained',reason,...(Number.isFinite(margin)&&{margin})});
const norm = value=>value.normalize('NFKC').toLowerCase();
const numberTerms = value=>new Set(value.match(/\b\d+\b/gu));
let initialized = false;
async function extract(bytes,budget,entries) {
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) throw TypeError('Expected local model ZIP bytes');
    const data = bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
    if (data.length>budget) throw Error('Model ZIP exceeds its byte budget');
    let expanded = 0;
    const contents = unzipSync(data,{filter(entry){
        if (!entries.includes(entry.name)) return false;
        expanded += entry.originalSize;
        if (expanded>budget) throw Error('Model ZIP expands beyond its budget');
        return true;
    }});
    await Promise.all(entries.map(async entry=>{
        if (!contents[entry] || await sha256(contents[entry])!==hashes[entry]) throw Error('Unexpected model component '+entry);
    }));
    return contents;
}
function batches(question,passages,tokenize) {
    const query = tokenize(question);
    if (!query.length || query.length>64) return null;
    const capacity = width-query.length-4, windows = [];
    const askedNumbers = numberTerms(question);
    for (const passage of passages) {
        const sourceNumbers = numberTerms(passage.text);
        if (![...askedNumbers].every(number=>sourceNumbers.has(number))) continue;
        const tokens = tokenize(passage.text);
        for (let start=0;start<tokens.length;start+=capacity-overlap) {
            windows.push({passage,tokens:tokens.slice(start,start+capacity)});
            if (windows.length>maxWindows) return null;
            if (start+capacity>=tokens.length) break;
        }
    }
    const prefix = [0,...query.map(token=>token.id),2,2];
    return {prefix,windows};
}
function inputBatch(prefix,group,session) {
    const size = prefix.length+Math.max(...group.map(row=>row.tokens.length))+1;
    const ids = new BigInt64Array(size*group.length).fill(1n), masks = new BigInt64Array(ids.length);
    for (const [i,{tokens}] of group.entries()) {
        const offset = i*size;
        const row = [...prefix,...tokens.map(token=>token.id),2];
        for (const [j,id] of row.entries()) ids[offset+j]=BigInt(id);
        masks.fill(1n,offset,offset+row.length);
    }
    const dimensions = [group.length,size];
    const inputs = {input_ids:new Tensor('int64',ids,dimensions),attention_mask:new Tensor('int64',masks,dimensions)};
    if (session.inputNames.includes('token_type_ids')) inputs.token_type_ids = new Tensor('int64',new BigInt64Array(ids.length),dimensions);
    return {inputs,size};
}
function readWindow(output,{tokens,passage},first,base) {
    const {start_logits:{data:starts},end_logits:{data:ends}} = output;
    const nullScore = starts[base]+ends[base];
    let best = null;
    for (const [i,token] of tokens.entries()) {
        if (token.start>=token.end || i>0 && tokens[i-1].start===token.start) continue;
        for (let j=i;j<Math.min(tokens.length,i+answerLimit);j++) {
            const end = tokens[j].end;
            if (end-token.start>220) break;
            const margin = starts[base+first+i]+ends[base+first+j]-nullScore;
            if (!(end>tokens[j].start && Number.isFinite(margin)) || best && margin<=best.margin) continue;
            const answer = passage.text.slice(token.start,end);
            if (!/[\p{L}\p{N}]/u.test(answer)) continue;
            best = {passage,start:token.start,end,answer,margin};
        }
    }
    return best;
}
export async function openRobertaReader({assets,wasmAssets,minimumMargin=5}={}) {
    if (!Number.isFinite(minimumMargin) || minimumMargin<-20 || minimumMargin>30) throw RangeError('Invalid answer margin');
    const files = await extract(assets,95e6,['model_int8.onnx','vocab.json','merges.txt']);
    if (!initialized) {
        const shared = await extract(wasmAssets,80e6,['ort.wasm']);
        env.wasm.numThreads = 1;
        env.wasm.proxy = false;
        env.wasm.wasmBinary = shared['ort.wasm'];
        initialized = true;
    }
    const tokenize = byteBpe(JSON.parse(decode.decode(files['vocab.json'])),decode.decode(files['merges.txt']));
    const session = await InferenceSession.create(files['model_int8.onnx'],{executionProviders:['wasm']});
    let closed = false,pending = Promise.resolve();
    async function run({question,passages}={},signal) {
        signal?.throwIfAborted();
        if (typeof question!=='string' || !question.trim() || question.length>512 || !Array.isArray(passages)) return abstain('input-budget');
        if (!passages.length || passages.length>6 || passages.some(passage=>typeof passage?.id!=='string' ||
            typeof passage.text!=='string' || !passage.text.trim() || typeof passage.source!=='string') ||
            new Set(passages.map(passage=>passage.id)).size!==passages.length ||
            passages.reduce((sum,passage)=>sum+passage.text.length,0)>16000) return abstain('input-budget');
        const agenda = batches(question,passages,tokenize);
        if (!agenda?.windows.length) return abstain('missing-context');
        const hits = [];
        for (let at=0;at<agenda.windows.length;at+=batchSize) {
            signal?.throwIfAborted();
            const group = agenda.windows.slice(at,at+batchSize), {inputs,size} = inputBatch(agenda.prefix,group,session);
            const output = await session.run(inputs);
            signal?.throwIfAborted();
            for (const [index,window] of group.entries()) {
                const best = readWindow(output,window,agenda.prefix.length,index*size);
                if (best) hits.push(best);
            }
        }
        hits.sort((a,b)=>b.margin-a.margin);
        const best = hits[0];
        if (!best || best.margin<minimumMargin) return abstain('low-margin',best?.margin);
        if (hits.some(hit=>hit.passage.id!==best.passage.id && hit.margin>=minimumMargin &&
            best.margin-hit.margin<2 && norm(best.answer)!==norm(hit.answer))) return abstain('conflicting-passages',best.margin);
        const {passage,answer,start,end,margin} = best;
        return {status:'answered',answer,margin,confidence:1/(1+Math.exp(minimumMargin-margin)),
            evidence:{passageId:passage.id,source:passage.source,...(passage.title&&{title:passage.title}),
                ...(passage.url&&{url:passage.url}),start,end,text:answer}};
    }
    return {answer(input,{signal}={}) {
        if (closed) throw Error('Reader is closed');
        const operation = pending.then(()=>run(input,signal));
        pending = operation.catch(()=>{});
        return operation;
    },async close(){
        if (closed) return;
        closed = true;
        await pending;
        await session.release();
    }};
}
