import {embeddingWidth} from './encoder.mjs';

const rowCap=100000;
const hex=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
function exactView(bytes,Type){
    if(!(bytes instanceof Uint8Array)||bytes.byteLength%Type.BYTES_PER_ELEMENT)
        throw new TypeError('Invalid vector index storage');
    const aligned=bytes.byteOffset%Type.BYTES_PER_ELEMENT?bytes.slice():bytes;
    return new Type(aligned.buffer,aligned.byteOffset,aligned.byteLength/Type.BYTES_PER_ELEMENT);
}

export function openPropertyVectors({rows,bytes,scales,revision}){
    if(!hex(revision)||!Array.isArray(rows)||!rows.length||rows.length>rowCap||
        rows.some(id=>typeof id!=='string'||!id||id.length>240))
        throw TypeError('Invalid property-vector manifest');
    const data=exactView(bytes,scales?Int8Array:Float32Array);
    const factors=scales?exactView(scales,Float32Array):null;
    if(data.length!==rows.length*embeddingWidth||
        factors&&(factors.length!==rows.length||factors.some(value=>!Number.isFinite(value)||value<=0)))
        throw TypeError('Invalid property-vector dimensions');
    const propertyRows=new Map();
    for(const [index,id] of rows.entries()){
        const indexes=propertyRows.get(id)??[];
        indexes.push(index);
        propertyRows.set(id,indexes);
    }
    function rank(vector,{allowed,limit=12,signal}={}){
        if(!(vector instanceof Float32Array)||vector.length!==embeddingWidth||
            vector.some(value=>!Number.isFinite(value))||!Number.isInteger(limit)||limit<1||limit>32)
            throw TypeError('Invalid property query vector');
        const properties=allowed?[...new Set(allowed)].map(id=>[id,propertyRows.get(id)]):propertyRows;
        const candidates=[];
        for(const [id,indexes] of properties){
            signal?.throwIfAborted();
            if(!indexes)continue;
            let score=-Infinity;
            for(const row of indexes){
                let dot=0;
                const base=row*embeddingWidth;
                for(let dim=0;dim<embeddingWidth;dim++)dot+=data[base+dim]*vector[dim];
                score=Math.max(score,factors?dot*factors[row]:dot);
            }
            if(Number.isFinite(score))candidates.push({id,score});
        }
        return candidates.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,limit);
    }
    return {revision,rank,propertyCount:propertyRows.size};
}
