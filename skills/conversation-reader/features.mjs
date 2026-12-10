import {words} from './language.mjs';

export const dimension = 768;
export const hiddenWidth = 32;

function hash(text) {
  let value=2166136261;
  for(let i=0;i<text.length;i++) value=Math.imul(value^text.charCodeAt(i),16777619);
  return value>>>0;
}

/** Encode only the masked relation region, never the two entities or gold labels. */
export function relationFeatures(predicate) {
  const tokens=words(predicate), grams=[];
  for(let i=0;i<tokens.length;i++){
    const marked='^'+tokens[i]+'$';
    grams.push('w:'+tokens[i]);
    if(i+1<tokens.length)grams.push('b:'+tokens[i]+' '+tokens[i+1]);
    for(let n=2;n<=4;n++)for(let pos=0;pos+n<=marked.length;pos++)
      grams.push('c:'+marked.slice(pos,pos+n));
  }
  const seen=new Set(grams), scale=1/Math.sqrt(Math.max(1,seen.size));
  const vector=new Float32Array(dimension);
  for(const gram of seen){
    const bits=hash(gram);
    vector[bits%dimension]+=(bits&0x80000000?-1:1)*scale;
  }
  return vector;
}
