import {createReadStream} from 'node:fs';
import {mkdtemp,open,rename,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createGunzip} from 'node:zlib';
import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {aliasRevision,aliases,format,graphUrl,normalizeAlias,parseAliases,parseTriple,publisher} from './format.mjs';

async function digest(path,signal) {
    const hash=createHash('sha256');
    for await(const block of createReadStream(path,{signal}))hash.update(block);
    return hash.digest('hex');
}

async function consume(stream,record,signal) {
    let row=0;
    const lines=createInterface({input:stream,crlfDelay:Infinity});
    for await(const line of lines) {
        signal?.throwIfAborted();
        record(line,++row);
    }
    return row;
}

async function consumeArchive(path,filename,record,signal) {
    const child=spawn('tar',['-xOzf',path,'--',filename],{stdio:['ignore','pipe','inherit'],signal});
    const closed=once(child,'close');
    try {
        const rows=await consume(child.stdout,record,signal);
        const [status]=await closed;
        if(status!==0||rows===0)throw Error('Cannot read the required alias member '+filename);
        return rows;
    } catch(error) {
        child.kill();
        await closed.catch(()=>{});
        throw error;
    }
}

export async function buildGraphDatabase({graph,archive,destination,expectedGraph,expectedAliases,signal}) {
    const hashes={graph:await digest(graph,signal),aliases:await digest(archive,signal)};
    if(hashes.graph!==expectedGraph||hashes.aliases!==expectedAliases)throw Error('Graph or alias source hash does not match its pinned input');
    destination=resolve(destination);
    const stage=await mkdtemp(join(dirname(destination),'.graph-import-'));
    const pending=join(stage,'graph.sqlite');
    try {
        const db=new DatabaseSync(pending);
        try {
            db.exec(`PRAGMA journal_mode=OFF;
                PRAGMA synchronous=OFF;
                PRAGMA cache_size=-98304;
                CREATE TABLE edge (row INTEGER PRIMARY KEY,subject INTEGER NOT NULL,predicate INTEGER NOT NULL,object INTEGER NOT NULL);
                CREATE TABLE alias_owner (kind TEXT NOT NULL,source_row INTEGER NOT NULL,owner INTEGER NOT NULL,
                    PRIMARY KEY(kind,source_row)) WITHOUT ROWID;
                CREATE TABLE alias (kind TEXT NOT NULL,source_row INTEGER NOT NULL,ordinal INTEGER NOT NULL,
                    owner INTEGER NOT NULL,text TEXT NOT NULL,key TEXT NOT NULL,
                    PRIMARY KEY(kind,source_row,ordinal)) WITHOUT ROWID;
                CREATE TABLE metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL) WITHOUT ROWID;
                BEGIN;`);
            const edge=db.prepare('INSERT INTO edge VALUES (?,?,?,?)');
            const compressed=createReadStream(graph,{signal}), decompressor=createGunzip();
            compressed.on('error',error=>decompressor.destroy(error));
            const triples=await consume(compressed.pipe(decompressor),(line,row)=>edge.run(row,...parseTriple(line,row)),signal);
            if(!triples)throw Error('No source triples found');
            const label=db.prepare('INSERT INTO alias VALUES (?,?,?,?,?,?)');
            const ownerRow=db.prepare('INSERT INTO alias_owner VALUES (?,?,?)');
            const counts={triples};
            for(const [kind,name]of aliases) {
                let labels=0;
                const rows=await consumeArchive(archive,name,(line,row)=>{
                    const {id,labels:entries}=parseAliases(line,row,kind);
                    ownerRow.run(kind,row,id);
                    for(const [ordinal,text]of entries.entries()) {
                        label.run(kind,row,ordinal+1,id,text,normalizeAlias(text));
                        labels++;
                    }
                },signal);
                counts[kind]={rows,labels};
            }
            signal?.throwIfAborted();
            db.exec(`CREATE INDEX edge_out ON edge(subject,predicate,object);
                CREATE INDEX edge_in ON edge(object,predicate,subject);
                CREATE INDEX edge_predicate ON edge(predicate);
                CREATE INDEX alias_lookup ON alias(kind,key,owner);
                CREATE INDEX alias_display ON alias(kind,owner,source_row,ordinal);`);
            const insert=db.prepare('INSERT INTO metadata VALUES (?,?)');
            for(const [key,value]of Object.entries({format,hashes,counts,publisher,graphUrl,aliasRevision}))
                insert.run(key,JSON.stringify(value));
            db.exec('COMMIT; PRAGMA journal_mode=DELETE;');
            if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('SQLite graph integrity check failed');
            const scalar=(query,...args)=>db.prepare(query).get(...args).n;
            if(scalar('SELECT count(*) AS n FROM edge')!==triples||
                aliases.some(([kind])=>scalar('SELECT count(*) AS n FROM alias_owner WHERE kind=?',kind)!==counts[kind].rows||
                    scalar('SELECT count(*) AS n FROM alias WHERE kind=?',kind)!==counts[kind].labels))
                throw Error('SQLite graph row accounting differs from the source');
            const handle=await open(pending,'r');
            try {await handle.sync();} finally {await handle.close();}
            signal?.throwIfAborted();
            await rename(pending,destination);
            return {destination,format,hashes,counts};
        } finally {db.close();}
    } finally {await rm(stage,{recursive:true,force:true});}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
    const [graph,archive,destination,expectedGraph,expectedAliases]=process.argv.slice(2);
    if(!expectedAliases)throw Error('Usage: node build.mjs GRAPH_GZIP ALIASES_TAR_GZIP OUTPUT_SQLITE GRAPH_SHA256 ALIAS_SHA256');
    console.log(JSON.stringify(await buildGraphDatabase({graph,archive,destination,expectedGraph,expectedAliases,signal}),null,2));
}
