import {unzipSync} from 'fflate';
import {sha256} from '../../knowledge/sha256.mjs';
import {openPropertyEncoder} from './encoder.mjs';
import {openPropertyVectors} from './vector-index.mjs';

const name='property-vectors-v1';
export async function openPropertyHypothesisAssets({load,model,vocab,wasm,qaRuntime,manifestDigest}){
    const metadata=await load('vectors.metadata');
    if(!(metadata instanceof Uint8Array)||metadata.byteLength>2e6||await sha256(metadata)!==manifestDigest)
        throw Error('Property vector manifest digest mismatch');
    const {format,revision,rows,index,scales}=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(metadata));
    if(format!==name)throw Error('Unexpected property vector asset format');
    const [bytes,factors]=await Promise.all([load('vectors.i8'),load('vectors.scales')]);
    if(await sha256(bytes)!==index||await sha256(factors)!==scales)throw Error('Property vector asset digest mismatch');
    const vectors=openPropertyVectors({rows,bytes,scales:factors,revision});
    if(qaRuntime){
        if(!(qaRuntime instanceof Uint8Array)||qaRuntime.byteLength>8e7)
            throw new TypeError('Expected bounded existing ONNX runtime assets');
        const runtime=unzipSync(qaRuntime,{filter:entry=>['ort.wasm','vocab.txt'].includes(entry.name)&&entry.originalSize<12e6});
        ({['ort.wasm']:wasm,['vocab.txt']:vocab}=runtime);
    }
    const encoder=await openPropertyEncoder({model,vocab,wasm,variant:'int8'});
    return {encoder,vectors,close:()=>encoder.close()};
}
