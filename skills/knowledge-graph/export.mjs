import {createHash} from 'node:crypto';
import {mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {serializeCircuit} from '../../lib/sop.mjs';
import {format} from './format.mjs';

const ref=id=>({$ref:id});
const wire=(id,type,fields)=>({id:ref(id),type:'graph.'+type,...fields});
const sha=text=>createHash('sha256').update(text).digest('hex');
const edge=({row,subject,predicate,object})=>wire('edge_'+row,'edge',{
    subject:'Q'+subject,predicate:'P'+predicate,object:'Q'+object,row,source:ref('source')
});
const owner=({kind,source_row,owner})=>wire('owner_'+kind+'_'+source_row,'alias-owner',{
    owner:kind+owner,row:source_row,source:ref('source')
});
const alias=({kind,source_row,ordinal,owner,text})=>wire('alias_'+kind+'_'+source_row+'_'+ordinal,'alias',{
    owner:kind+owner,row:source_row,ordinal,text,source:ref('source')
});

/** Write the immutable local pack's full typed graph projection in bounded shards. */
export async function exportGraphSop(database,destination,{shardSize=2000,signal}={}) {
    if(!Number.isSafeInteger(shardSize)||shardSize<1||shardSize>2000)throw Error('Invalid SOP shard size');
    const path=resolve(destination);
    const stage=await mkdtemp(join(dirname(path),'.graph-wires-'));
    try {
        const db=new DatabaseSync(database,{readOnly:true});
        try {
            const metadata=Object.fromEntries(db.prepare('SELECT key,value FROM metadata').all()
                .map(({key,value})=>[key,JSON.parse(value)]));
            if(metadata.format!==format)throw Error('Invalid graph snapshot format');
            const source=wire('source','source',{...metadata.hashes,publisher:metadata.publisher});
            const inventory=[];
            let pending=[],count=0;
            async function seal(prefix) {
                if(!pending.length)return;
                const number=inventory.length+1;
                const name=prefix+'-'+String(number).padStart(6,'0')+'.sop';
                const text=serializeCircuit([source,...pending]);
                await writeFile(join(stage,name),text,{signal,flag:'wx'});
                inventory.push(wire('shard_'+number,'shard',{path:name,rows:pending.length,digest:sha(text)}));
                count+=pending.length;
                pending=[];
            }
            for(const [query,prefix,convert]of [
                ['SELECT row,subject,predicate,object FROM edge ORDER BY row','edges',edge],
                ['SELECT kind,source_row,owner FROM alias_owner ORDER BY kind,source_row','owners',owner],
                ['SELECT kind,source_row,ordinal,owner,text FROM alias ORDER BY kind,source_row,ordinal','aliases',alias]
            ]) {
                for(const row of db.prepare(query).iterate()) {
                    pending.push(convert(row));
                    if(pending.length===shardSize) {
                        signal?.throwIfAborted();
                        await seal(prefix);
                    }
                }
                await seal(prefix);
            }
            const expected=metadata.counts.triples+metadata.counts.Q.rows+metadata.counts.P.rows+
                metadata.counts.Q.labels+metadata.counts.P.labels;
            if(count!==expected)throw Error('Incomplete SOP graph export');
            await writeFile(join(stage,'inventory.sop'),serializeCircuit([source,...inventory]),{signal,flag:'wx'});
            signal?.throwIfAborted();
            await rename(stage,path);
            return {path,wires:count,shards:inventory.length,hashes:metadata.hashes};
        } finally {db.close();}
    } finally {await rm(stage,{recursive:true,force:true});}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
    const [database,output]=process.argv.slice(2);
    if(!output)throw Error('Usage: node export.mjs SQLITE NEW_OUTPUT_DIRECTORY');
    console.log(JSON.stringify(await exportGraphSop(database,output),null,2));
}
