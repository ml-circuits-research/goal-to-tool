import {readZipFiles} from '../../knowledge/zip-files.mjs';
import {dimension, hiddenWidth, relationFeatures} from './features.mjs';
import {relations} from './language.mjs';

const weights = new WeakMap();

export function loadRelationModel(metadata, bytes) {
  if (typeof metadata !== 'string' || metadata.length > 4096 || !(bytes instanceof Uint8Array))
    throw new TypeError('Expected a conversation-reader model');
  const spec=JSON.parse(metadata);
  if (!spec || spec.version!==1 || spec.dimension!==dimension || spec.classes!==relations.length ||
      !['neural','linear'].includes(spec.mode) || spec.hidden!==(spec.mode==='neural'?hiddenWidth:0) ||
      !/^[a-f0-9]{64}$/u.test(spec.trainingDigest) ||
      (spec.threshold!==undefined&&(!Number.isFinite(spec.threshold)||spec.threshold<.5||spec.threshold>1)))
    throw new TypeError('Unsupported relation model');
  const layers=spec.hidden?[[dimension,spec.hidden],[spec.hidden,spec.classes]]:[[dimension,spec.classes]];
  const count=layers.reduce((sum,[input,output])=>sum+(input+1)*output,0);
  if (bytes.length!==4*count) throw new TypeError('Incorrect relation weights length');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let offset=0;
  const read=()=>{
    const value=view.getFloat32(offset,true);offset+=4;
    if(!Number.isFinite(value))throw new TypeError('Nonfinite relation weights');
    return value;
  };
  const model=Object.freeze({mode:spec.mode,trainingDigest:spec.trainingDigest,parameters:count,threshold:spec.threshold});
  weights.set(model,layers.map(([input,output])=>({
    input,output,
    matrix:Float32Array.from({length:input*output},read),
    bias:Float32Array.from({length:output},read),
  })));
  return model;
}

export async function loadConversationReaderZip(bytes) {
  const files=await readZipFiles(bytes,{maxBytes:384*1024,maxFiles:2});
  const data=files.get('weights.b64');
  if(files.size!==2||!files.has('model.json')||typeof data!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/u.test(data))
    throw new TypeError('Invalid portable conversation-reader archive');
  return loadRelationModel(files.get('model.json'),Uint8Array.from(atob(data),char=>char.charCodeAt(0)));
}

export function relationLogits(model,predicate) {
  const layers=weights.get(model);
  if(!layers)throw new TypeError('Expected a loaded relation model');
  let value=relationFeatures(predicate);
  for(const [index,layer] of layers.entries()){
    const next=new Float32Array(layer.output);
    for(let row=0;row<next.length;row++){
      let sum=layer.bias[row];
      for(let col=0;col<value.length;col++)sum+=layer.matrix[row*value.length+col]*value[col];
      next[row]=index+1===layers.length?sum:Math.tanh(sum);
    }
    value=next;
  }
  return value;
}

export function relationConfidence(model,predicate,relation) {
  const slot=relations.indexOf(relation);
  if(slot<0)throw new TypeError('Unknown requested relation');
  const logits=relationLogits(model,predicate);
  const max=Math.max(...logits);
  const mass=Array.from(logits,value=>Math.exp(value-max));
  return mass[slot]/mass.reduce((sum,value)=>sum+value,0);
}
