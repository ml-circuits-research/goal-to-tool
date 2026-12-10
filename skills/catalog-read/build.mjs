import {mkdir,readFile,writeFile,rm,rename} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {parseSop} from '../../lib/sop.mjs';
import {catalogName} from './store.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const github='https://github.com/ml-circuits-research/sop-knowledge-worlds';
const raw='https://raw.githubusercontent.com/ml-circuits-research/sop-knowledge-worlds/';
export async function buildCatalogFactDatabase(spec,destination,{checkout=process.env.SOP_CATALOG_WORLDS}={}) {
    const acquire=async path=>{
        if(checkout)return readFile(join(checkout,path));
        const response=await fetch(raw+spec.revision+'/'+path,{signal:AbortSignal.timeout(40_000)});
        if(!response.ok)throw Error('Pinned source file unavailable: '+path);
        return Buffer.from(await response.arrayBuffer());
    };
    const base='docs/worlds/'+spec.world;
    const inventory=await acquire(base+'/inventory.sop');
    if(sha(inventory)!==spec.inventory)throw Error('Unexpected catalog source inventory');
    const shards=parseSop(inventory.toString('utf8')).wires;
    const files=[];
    for(let i=0;i<shards.length;i+=8)files.push(...await Promise.all(shards.slice(i,i+8).map(async entry=>{
        if(!/^[a-z0-9-]+\.sop$/u.test(entry.filename))throw Error('Invalid source shard filename');
        const path=base+'/shards/'+entry.filename;
        const bytes=await acquire(path);
        if(bytes.length!==Number(entry.bytes)||sha(bytes)!==entry.digest)throw Error('Unexpected catalog source shard '+path);
        return {path,text:bytes.toString('utf8')};
    })));
    await mkdir(destination,{recursive:true});
    const path=join(destination,spec.name+'.sqlite'),pending=path+'.pending';
    await rm(pending,{force:true});
    const db=new DatabaseSync(pending);
    const counts={entities:0,assertions:0,shards:files.length};
    try {
        db.exec(`PRAGMA journal_mode=DELETE;
            CREATE TABLE metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL) WITHOUT ROWID;
            CREATE TABLE entity (id TEXT PRIMARY KEY,name TEXT NOT NULL,disambiguator TEXT NOT NULL,
                file INTEGER NOT NULL,line INTEGER NOT NULL) WITHOUT ROWID;
            CREATE TABLE alias (normalized TEXT NOT NULL,entity TEXT NOT NULL,PRIMARY KEY(normalized,entity)) WITHOUT ROWID;
            CREATE TABLE assertion (entity TEXT NOT NULL,field TEXT NOT NULL,value TEXT NOT NULL,
                PRIMARY KEY(entity,field)) WITHOUT ROWID;
            BEGIN;`);
        const entity=db.prepare('INSERT INTO entity VALUES (?,?,?,?,?)');
        const alias=db.prepare('INSERT OR IGNORE INTO alias VALUES (?,?)');
        if(spec.scope)db.exec('CREATE TABLE qualifier (entity TEXT PRIMARY KEY,value TEXT NOT NULL) WITHOUT ROWID;');
        const insertScope=spec.scope?db.prepare('INSERT INTO qualifier VALUES (?,?)'):null;
        const assertion=db.prepare('INSERT INTO assertion VALUES (?,?,?)');
        for(const [index,{text}] of files.entries()) {
            const {wires,sourceLocations}=parseSop(text);
            for(const wire of wires) {
                if(wire.type!==spec.type||wire['core.source']!==spec.source||typeof wire.name!=='string')
                    throw Error('Invalid catalog entity wire');
                const id=String(wire[spec.identity]);
                const at=sourceLocations[wire.id.$ref];
                if(!id||id==='undefined'||!Number.isSafeInteger(at))throw Error('Invalid catalog entity identity');
                entity.run(id,wire.name,spec.disambiguator.map(field=>wire[field]).filter(Boolean).join(', '),index,at);
                if(insertScope)insertScope.run(id,catalogName(wire[spec.scope]));
                const aliases=[wire.name,...spec.aliases.flatMap(key=>[].concat(wire[key]??[])),
                    ...spec.delimitedAliases?.flatMap(key=>wire[key]?.split(',')??[])??[]];
                for(const label of aliases)if(typeof label==='string'&&label.trim())alias.run(catalogName(label),id);
                counts.entities++;
                for(const field of spec.fields) {
                    const value=wire[field];
                    if(value===undefined||value==='')continue;
                    if(!['string','number','boolean'].includes(typeof value))throw Error('Expected a typed scalar catalog property');
                    assertion.run(id,field,JSON.stringify(value));
                    counts.assertions++;
                }
            }
        }
        if(counts.entities!==spec.entities)throw Error('Catalog distribution is missing source entities');
        const metadata=db.prepare('INSERT INTO metadata VALUES (?,?)');
        for(const [key,value] of Object.entries({format:'1',source:spec.name,revision:spec.revision,
            ...spec.scope&&{scope:spec.scope},accounting:JSON.stringify(counts),paths:JSON.stringify(files.map(file=>file.path)),
            origin:JSON.stringify({base:github+'/blob/'+spec.revision+'/',title:spec.title,source:spec.source,
                license:spec.license,licenseUrl:spec.licenseUrl})}))metadata.run(key,value);
        db.exec('COMMIT;');
        if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Catalog SQLite integrity failure');
    } finally {db.close();}
    await rename(pending,path);
    const bytes=await readFile(path);
    await writeFile(path+'.gz',gzipSync(bytes,{level:9}));
    return {...counts,rawBytes:bytes.length,sha256:sha(bytes)};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
    const [output,local,name='pantheon-1']=process.argv.slice(2);
    const {catalogFactSources}=await import('./sources.mjs');
    console.log(JSON.stringify(await buildCatalogFactDatabase(catalogFactSources[name],output,{checkout:local})));
}
