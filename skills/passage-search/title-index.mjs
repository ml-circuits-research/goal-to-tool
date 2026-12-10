const encoder=new TextEncoder();
const bound=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
const digestPattern=/^[0-9a-f]{64}$/u;

export function exactTitleKey(title){
    return title.normalize('NFC').toLowerCase().replace(/(^|\s)(\p{L})\.(?=\s|$)/gu,'$1$2')
        .trim().replace(/\s+/gu,' ');
}
export function titleBucket(key,count){
    let hash=2166136261;
    for(const byte of encoder.encode(key))hash=Math.imul(hash^byte,16777619);
    return (hash>>>0)%count;
}
export const titleShard=(key,count)=>'t'+String(titleBucket(key,count)).padStart(3,'0')+'.json.gz';
export const recordShard=(row,count)=>'r'+String(Math.floor(row/count)).padStart(4,'0')+'.json.gz';
export async function passageShardBytes(raw){
    if(raw instanceof Response){
        if(!raw.ok)throw Error('Passage shard request failed: '+raw.status);
        return new Uint8Array(await raw.arrayBuffer());
    }
    return raw instanceof Uint8Array?raw:new Uint8Array(raw);
}
export async function passageDigest(bytes){
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return Array.from(hash,byte=>byte.toString(16).padStart(2,'0')).join('');
}
export function validTitleRecord(record){
    return Array.isArray(record)&&record.length===4&&record.every(value=>typeof value==='string'&&value.length>0)&&
        record[2].startsWith('https://')&&Boolean(exactTitleKey(record[1]));
}
const entryValid=entry=>bound(entry?.bytes,1,50_000_000)&&digestPattern.test(entry?.sha256??'');

/** An exact title is an article pointer, not a globally verified entity identity. */
export function createExactTitleLookup({loadTitleShard,loadShard,source,decodeShard,describe,cacheShards}){
    let open;
    const cache=new Map();
    function index(){
        return open??=(async()=>{
            const base=await source();
            const raw=await passageShardBytes(await loadTitleShard('titles-manifest.json.gz'));
            if(raw.length>1_000_000)throw Error('Title index manifest exceeds budget');
            const title=await decodeShard(raw);
            if(title?.format!==1||title.baseManifestSha256!==base.sha256||title.sourceRevision!==base.manifest.sourceRevision||
                title.articles!==base.manifest.articles||title.recordsPerShard!==base.manifest.recordsPerShard||
                !bound(title.buckets,1,1000)||!title.shards||!title.records)
                throw Error('Exact title index does not match the passage corpus');
            return {title,base:base.manifest};
        })().catch(error=>{open=undefined;throw error;});
    }
    function read(name,load,entry){
        if(cache.has(name)){
            const value=cache.get(name);
            cache.delete(name);
            cache.set(name,value);
            return value;
        }
        const value=(async()=>{
            const raw=await passageShardBytes(await load(name));
            if(raw.length!==entry.bytes||await passageDigest(raw)!==entry.sha256)throw Error('Invalid exact title shard: '+name);
            return decodeShard(raw);
        })().catch(error=>{cache.delete(name);throw error;});
        if(cacheShards){
            cache.set(name,value);
            if(cache.size>cacheShards)cache.delete(cache.keys().next().value);
        }
        return value;
    }
    return async (name,{limit=4,maxBytes=1_000_000,maxShards=6,signal}={})=>{
        if(typeof name!=='string'||name.length>240||!bound(limit,1,20)||!bound(maxBytes,1,64_000_000)||
            !bound(maxShards,1,21))throw TypeError('Invalid exact-title request or budget');
        const key=exactTitleKey(name);
        if(!key)return {status:'not-found',complete:true,passages:[],matches:0,bytes:0,shards:0};
        signal?.throwIfAborted();
        const {title,base}=await index();
        const shard=titleShard(key,title.buckets);
        const seen=new Set();
        let bytes=0, limited=false;
        async function get(name,load,entry){
            signal?.throwIfAborted();
            if(!entryValid(entry))throw Error('Missing exact title shard: '+name);
            if(!seen.has(name)){
                if(seen.size>=maxShards||bytes+entry.bytes>maxBytes){limited=true;return null;}
                seen.add(name);
                bytes+=entry.bytes;
            }
            const data=await read(name,load,entry);
            signal?.throwIfAborted();
            return data;
        }
        const result=(status,passages,matches,complete)=>({status,passages,matches,complete,bytes,shards:seen.size});
        const titles=await get(shard,loadTitleShard,title.shards[shard]);
        if(limited)return result('budget',[],null,false);
        const pointers=Object.hasOwn(titles,key)?titles[key]:[];
        if(!Array.isArray(pointers)||pointers.some((row,index)=>!bound(row,0,base.articles-1)||(index&&row<=pointers[index-1])))
            throw Error('Invalid title row pointers');
        const passages=[];
        for(const row of pointers.slice(0,limit)){
            const name=recordShard(row,base.recordsPerShard);
            const entry=title.records[name];
            if(entry?.bytes!==base.shards[name])throw Error('Title record points outside the passage corpus');
            const values=await get(name,loadShard,entry);
            if(!values)break;
            const record=values[row%base.recordsPerShard];
            if(!validTitleRecord(record)||exactTitleKey(record[1])!==key)throw Error('Title pointer did not resolve to its indexed title');
            passages.push(describe({record},base));
        }
        return result(pointers.length>1?'ambiguous':limited?'budget':pointers.length===1?'ok':'not-found',
            passages,pointers.length,!limited&&pointers.length<=limit);
    };
}
