// Build the transport files from one verified canonical SOP world release.
import {readFile,writeFile,rm,rename,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {zipSync,strFromU8} from 'fflate';
import {parseSop} from '../../lib/sop.mjs';
import {release,worldRevision,sopSha256,pinnedFiles} from './release.mjs';
import {decodeSchemaVocabulary} from './wires.mjs';
import {normalizeLabel} from './read.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const world='k.schema-vocabulary';
const pinnedRoot='https://raw.githubusercontent.com/ml-circuits-research/sop-knowledge-worlds/'+worldRevision+'/';

const kinds=['rdfs:Class','rdf:Property'];
const list=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const english=value=>list(value).flatMap(item=>typeof item==='string'?[item]:
    typeof item?.['@value']==='string'&&(!item['@language']||item['@language']==='en')?[item['@value']]:[]);

function createDatabase(path,decoded) {
    const db=new DatabaseSync(path);
    const {nodes,edges,document}=decoded;
    const sections={};
    const account={nodes:nodes.length,statements:nodes.reduce((n,{record})=>n+Object.keys(record).length-1,0),
        edges:edges.length,values:decoded.values,wires:decoded.wires,anchors:decoded.anchors,
        classes:0,properties:0,other:0,retired:0,superseded:0,schemaNodes:0,externalNodes:0,labels:0,
        domainTerms:0,rangeTerms:0,literals:0,sections};
    try {
        db.exec(`
            PRAGMA journal_mode=DELETE;
            PRAGMA page_size=4096;
            PRAGMA application_id=1397702736;
            PRAGMA user_version=1;
            CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL) WITHOUT ROWID;
            CREATE TABLE term(iri TEXT PRIMARY KEY,identifier TEXT NOT NULL UNIQUE,kind TEXT NOT NULL,
                label TEXT,comment TEXT,section TEXT NOT NULL,retired INTEGER NOT NULL,record TEXT NOT NULL) WITHOUT ROWID;
            CREATE TABLE alias(normalized TEXT NOT NULL,iri TEXT NOT NULL,PRIMARY KEY(normalized,iri)) WITHOUT ROWID;
            CREATE TABLE relation(subject TEXT NOT NULL,predicate TEXT NOT NULL,target TEXT NOT NULL,ordinal INTEGER NOT NULL,
                identifier TEXT NOT NULL,resolved INTEGER NOT NULL, wireId TEXT NOT NULL,targetWire TEXT NOT NULL,
                PRIMARY KEY(subject,predicate,ordinal)) WITHOUT ROWID;
            CREATE INDEX relation_reverse ON relation(predicate,target,subject,ordinal);
            CREATE TABLE literal(subject TEXT NOT NULL,predicate TEXT NOT NULL,ordinal INTEGER NOT NULL,
                lexical TEXT NOT NULL,normalized TEXT NOT NULL,datatype TEXT NOT NULL,language TEXT NOT NULL,
                PRIMARY KEY(subject,predicate,ordinal)) WITHOUT ROWID;
            CREATE INDEX literal_value ON literal(predicate,normalized,subject,ordinal);
            BEGIN;
        `);
        const term=db.prepare('INSERT INTO term VALUES(?,?,?,?,?,?,?,?)');
        const alias=db.prepare('INSERT OR IGNORE INTO alias VALUES(?,?)');
        const relation=db.prepare('INSERT INTO relation VALUES(?,?,?,?,?,?,?,?)');
        const literal=db.prepare('INSERT INTO literal VALUES(?,?,?,?,?,?,?)');
        for(const {iri,record} of nodes) {
            const identifier=record['@id'], types=list(record['@type']);
            const kind=types.includes(kinds[0])?'class':types.includes(kinds[1])?'property':'other';
            const labels=english(record['rdfs:label']), label=labels[0]??null;
            const comment=english(record['rdfs:comment'])[0]??null;
            const schemaNode=iri.startsWith('https://schema.org/');
            const section=record['schema:isPartOf']?.['@id']??(schemaNode?'core':'external');
            const retired=section==='https://attic.schema.org';
            term.run(iri,identifier,kind,label,comment,section,Number(retired),JSON.stringify(record));
            const aliases=[identifier,iri,...schemaNode?[iri.slice('https://schema.org/'.length)]:[],...labels];
            for(const value of aliases) alias.run(normalizeLabel(value),iri);
            account[kind==='class'?'classes':kind==='property'?'properties':'other']++;
            account[schemaNode?'schemaNodes':'externalNodes']++;
            account.retired+=Number(retired);
            account.superseded+=Number(Boolean(record['schema:supersededBy']));
            account.labels+=Number(Boolean(label));
            account.domainTerms+=Number(Boolean(record['schema:domainIncludes']));
            account.rangeTerms+=Number(Boolean(record['schema:rangeIncludes']));
            sections[section]=(sections[section]??0)+1;
            for(const [predicate,raw] of Object.entries(record)) {
                if(predicate==='@id'||predicate==='@type') continue;
                for(const [index,value] of list(raw).entries()) {
                    const object=value!==null&&typeof value==='object';
                    const content=object?value['@value']:value;
                    if(content===undefined||content!==null&&typeof content==='object') continue;
                    const lexical=String(content);
                    const datatype=object?value['@type']??'':content===null?'null':typeof content;
                    const language=object?value['@language']??'':'';
                    literal.run(iri,predicate,index+1,lexical,normalizeLabel(lexical),datatype,language);
                    account.literals++;
                }
            }
        }
        for(const edge of edges) relation.run(edge.subject,edge.predicate,edge.target,edge.ordinal,edge.identifier,
            Number(edge.resolved),edge.wireId,edge.targetWire);
        const meta=db.prepare('INSERT INTO metadata VALUES(?,?)');
        for(const [key,value] of Object.entries({format:'1',release:release.version,sourceSha256:release.sha256,
            sopSha256,context:JSON.stringify(document['@context']),accounting:JSON.stringify(account)})) meta.run(key,value);
        db.exec('COMMIT; PRAGMA optimize;');
        if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok') throw Error('Invalid Schema.org SQLite output');
    } finally {db.close();}
    return account;
}

export async function buildSchemaVocabulary(output,{checkout=process.env.SOP_SCHEMA_VOCABULARY_WORLD}={}) {
    await mkdir(output,{recursive:true});
    const fetchFile=async path=>{
        if(checkout) return readFile(join(resolve(checkout),path));
        const response=await fetch(pinnedRoot+path,{signal:AbortSignal.timeout(40_000)});
        if(!response.ok) throw Error('Pinned Schema.org world unavailable: '+path+' ('+response.status+')');
        return new Uint8Array(await response.arrayBuffer());
    };
    const worldPath='docs/worlds/'+world+'/';
    const files={};
    await Promise.all(Object.entries(pinnedFiles).map(async ([filename,hash])=>{
        const path=['SOURCE.md','CC-BY-SA-3.0.txt'].includes(filename)?'sources/schema-org/'+filename:worldPath+filename;
        const bytes=await fetchFile(path);
        if(sha(bytes)!==hash) throw Error('Unexpected pinned Schema.org world file '+path);
        files[filename]=bytes;
    }));
    const inventory=parseSop(strFromU8(files['inventory.sop'])).wires;
    const entries=new Map();
    for(let start=0;start<inventory.length;start+=8) await Promise.all(inventory.slice(start,start+8).map(async row=>{
        const filename='shards/'+row.filename;
        const bytes=await fetchFile(worldPath+filename);
        if(bytes.length!==row.bytes||sha(bytes)!==row.digest) throw Error('Unexpected Schema.org world shard '+row.filename);
        entries.set(filename,bytes);
    }));
    const shards=[...entries].sort(([a],[b])=>a<b?-1:a>b?1:0);
    const hash=createHash('sha256');
    shards.forEach(([,value])=>hash.update(value));
    if(hash.digest('hex')!==sopSha256) throw Error('Unexpected Schema.org canonical wire digest');
    const decoded=decodeSchemaVocabulary(shards.map(([,bytes])=>strFromU8(bytes)),{source:'schema-org '+release.version});
    if(decoded.snapshot.digest!==release.sha256||decoded.nodes.length!==release.nodes)
        throw Error('Invalid vocabulary snapshot manifest');
    const path=join(output,'schema-vocabulary.sqlite'), pending=path+'.building';
    await rm(pending,{force:true});
    try {
        const accounting=createDatabase(pending,decoded);
        await rename(pending,path);
        await writeFile(path+'.gz',gzipSync(await readFile(path),{level:9}));
        await writeFile(join(output,'schema-vocabulary.zip'),zipSync(Object.fromEntries(
            [...Object.entries(files),...shards].sort(([a],[b])=>a<b?-1:a>b?1:0)),{mtime:new Date('2000-01-01T00:00:00Z')}));
        return accounting;
    } finally {await rm(pending,{force:true});}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
    const [output,checkout]=process.argv.slice(2);
    if(!output) throw Error('Usage: node skills/schema-vocabulary/build.mjs OUTPUT [PINNED_WORLD_CHECKOUT]');
    console.log(JSON.stringify(await buildSchemaVocabulary(output,{checkout})));
}
