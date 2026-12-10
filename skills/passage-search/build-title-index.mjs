import {readFile,mkdtemp,rename,rm,writeFile,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync,gzipSync} from 'node:zlib';
import {exactTitleKey,recordShard,titleBucket,titleShard,validTitleRecord} from './title-index.mjs';

const read = bytes => JSON.parse(gunzipSync(bytes));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const compress = value => gzipSync(JSON.stringify(value),{level:9});

export async function buildTitleIndex(corpusDirectory,outputDirectory){
    const source = await readFile(join(corpusDirectory,'manifest.json.gz'));
    const base = read(source);
    const {articles,recordsPerShard,sourceRevision} = base;
    if(base.format!==1||!Number.isSafeInteger(articles)||articles<1||articles>10_000_000||
        !Number.isSafeInteger(recordsPerShard)||recordsPerShard<1||recordsPerShard>4096||
        typeof sourceRevision!=='string'||!base.shards)throw Error('Invalid passage corpus');
    const buckets=128;
    const entries=Array.from({length:buckets},()=>Object.create(null));
    const records={};
    const shards={};
    let keys=0;
    for(let row=0;row<articles;row+=recordsPerShard){
        const name=recordShard(row,recordsPerShard);
        const raw=await readFile(join(corpusDirectory,name));
        if(raw.length!==base.shards[name])throw Error('Unexpected corpus shard size: '+name);
        records[name]={bytes:raw.length,sha256:digest(raw)};
        const values=read(raw);
        if(!Array.isArray(values)||values.length!==Math.min(recordsPerShard,articles-row))
            throw Error('Unexpected corpus shard record count: '+name);
        for(const [offset,record] of values.entries()){
            if(!validTitleRecord(record))throw Error('Invalid passage record: '+(row+offset));
            const key=exactTitleKey(record[1]);
            const bucket=entries[titleBucket(key,buckets)];
            if(!Object.hasOwn(bucket,key)){bucket[key]=[];keys++;}
            bucket[key].push(row+offset);
        }
    }
    const output=resolve(outputDirectory);
    const staging=await mkdtemp(join(dirname(output),'.title-index-'));
    try{
        for(const [index,values] of entries.entries()){
            const name='t'+String(index).padStart(3,'0')+'.json.gz';
            if(Object.keys(values).some(key=>titleShard(key,buckets)!==name))throw Error('Incorrect title shard');
            const raw=compress(values);
            shards[name]={bytes:raw.length,sha256:digest(raw)};
            await writeFile(join(staging,name),raw);
        }
        const manifest=compress({format:1,baseManifestSha256:digest(source),sourceRevision,articles,recordsPerShard,
            buckets,keys,shards,records});
        await writeFile(join(staging,'titles-manifest.json.gz'),manifest);
        await lstat(output).then(()=>{throw Error('Title index destination already exists');},error=>{
            if(error.code!=='ENOENT')throw error;
        });
        await rename(staging,output);
        return {articles,keys,collisions:articles-keys,buckets,manifestSha256:digest(manifest),baseManifestSha256:digest(source),
            bytes:manifest.length+Object.values(shards).reduce((sum,shard)=>sum+shard.bytes,0),
            maximumBucketBytes:Math.max(...Object.values(shards).map(shard=>shard.bytes))};
    } finally {
        await rm(staging,{recursive:true,force:true});
    }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
    const [corpus,output]=process.argv.slice(2);
    if(!corpus||!output)throw Error('Usage: node build-title-index.mjs CORPUS_DIRECTORY OUTPUT_DIRECTORY');
    console.log(JSON.stringify(await buildTitleIndex(corpus,output)));
}
