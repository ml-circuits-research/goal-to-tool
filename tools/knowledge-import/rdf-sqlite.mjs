import {statfsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {decodeShard} from './rdf-wires.mjs';
import {openZip,zipEntries,entryStream,readBounded} from './zip.mjs';

const labelPredicates=new Set([
    'http://www.w3.org/2000/01/rdf-schema#label',
    'http://schema.org/alternateName','https://schema.org/alternateName',
    'http://www.w3.org/2004/02/skos/core#prefLabel','http://www.w3.org/2004/02/skos/core#altLabel'
]);
const normalized=value=>value.normalize('NFC').trim().toLowerCase().replace(/\s+/gu,' ');
const digest=value=>createHash('sha256').update(value).digest();
const bytes=db=>db.prepare('PRAGMA page_count').get().page_count*db.prepare('PRAGMA page_size').get().page_size;
const ms=start=>Math.round(performance.now()-start);

export async function buildRdfDatabase(path,{directory,parts,source,shardDigest,occurrenceDigest,verifyShard,coverage,reserve}){
    const db=new DatabaseSync(path);
    const accounting={quads:0,terms:0,labels:0,quoted:0,spellingForms:0,payloadBytes:0};
    const start=performance.now();
    const signature=createHash('sha256'), logical=createHash('sha256');
    function ensureCapacity(additional=0){
        const fs=statfsSync(directory);
        if(fs.bavail*fs.bsize<reserve+additional)throw Error('RDF SQLite build reached its disk reserve');
    }
    try{
        db.exec(`
            PRAGMA journal_mode=DELETE;
            PRAGMA temp_store=FILE;
            PRAGMA cache_size=-65536;
            PRAGMA user_version=1;
            CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL) WITHOUT ROWID;
            CREATE TABLE term(id INTEGER PRIMARY KEY,digest BLOB NOT NULL UNIQUE,identity TEXT NOT NULL);
            CREATE TABLE occurrence(ordinal INTEGER PRIMARY KEY,subject INTEGER NOT NULL,predicate INTEGER NOT NULL,object INTEGER NOT NULL);
            CREATE TABLE spelling(ordinal INTEGER PRIMARY KEY,terms TEXT NOT NULL);
            CREATE TABLE label(ordinal INTEGER PRIMARY KEY,normalized TEXT NOT NULL,language TEXT NOT NULL,subject INTEGER NOT NULL);
        `);
        const read=db.prepare('SELECT id,identity FROM term WHERE digest=?');
        const insert=db.prepare('INSERT INTO term(digest,identity) VALUES(?,?)');
        const occurrence=db.prepare('INSERT INTO occurrence VALUES(?,?,?,?)');
        const spelling=db.prepare('INSERT INTO spelling VALUES(?,?)');
        const label=db.prepare('INSERT INTO label VALUES(?,?,?,?)');
        const memo=new Map();
        function intern(term){
            let identity=term;
            if(term[0]==='literal')identity=term.slice(0,4);
            if(term[0]==='blank')identity=['blank',source.identity,term[1]];
            if(term[0]==='quoted')identity=['quoted',...term.slice(1).map(intern)];
            const key=JSON.stringify(identity);
            if(memo.has(key))return memo.get(key);
            const hash=digest(key), previous=read.get(hash);
            if(previous&&previous.identity!==key)throw Error('RDF dictionary hash collision');
            const id=previous?.id??Number(insert.run(hash,key).lastInsertRowid);
            if(!previous)accounting.terms++;
            memo.set(key,id);
            if(memo.size>65536)memo.delete(memo.keys().next().value);
            return id;
        }
        function rawVariant(term){
            return term[0]==='literal'?term[3]!==term[4]:term[0]==='quoted'&&term.slice(1).some(rawVariant);
        }
        for(const part of parts){
            const zip=await openZip(join(directory,part));
            try{
                db.exec('BEGIN');
                for await(const entry of zipEntries(zip)){
                    const text=(await readBounded(await entryStream(zip,entry),300_000)).toString('utf8');
                    verifyShard(text);
                    signature.update(text);
                    const decoded=decodeShard(text);
                    if(JSON.stringify(decoded.source)!==JSON.stringify(source))throw Error('Mismatched source identity in RDF shard');
                    for(const {ordinal,triple} of decoded.quads){
                        if(ordinal!==accounting.quads+1)throw Error('RDF occurrence order does not match source');
                        if(ordinal%4096===1)ensureCapacity(8_388_608);
                        logical.update(JSON.stringify(triple)+'\n');
                        const ids=triple.map(intern);
                        occurrence.run(ordinal,...ids);
                        const [subject,predicate,object]=triple;
                        if(subject[0]==='quoted'||object[0]==='quoted')accounting.quoted++;
                        if(triple.some(rawVariant)){
                            spelling.run(ordinal,JSON.stringify(triple));
                            accounting.spellingForms++;
                        }
                        if(object[0]==='literal'&&labelPredicates.has(predicate[1])&&normalized(object[1])){
                            label.run(ordinal,normalized(object[1]),object[3],ids[0]);
                            accounting.labels++;
                        }
                        accounting.quads++;
                    }
                }
                db.exec('COMMIT');
            }finally{zip.close();}
        }
        if(signature.digest('hex')!==shardDigest)throw Error('RDF shard digest mismatch');
        if(logical.digest('hex')!==occurrenceDigest)throw Error('SOP changed an RDF term or occurrence');
        accounting.payloadBytes=bytes(db);
        const ingestMs=ms(start), indexStart=performance.now();
        // Build scratch and growing indexes share the output filesystem.
        ensureCapacity(accounting.payloadBytes);
        db.exec(`
            CREATE INDEX occurrence_forward ON occurrence(subject,predicate,ordinal);
            CREATE INDEX occurrence_reverse ON occurrence(object,predicate,ordinal);
            CREATE INDEX label_lookup ON label(normalized,language,subject);
        `);
        const indexMs=ms(indexStart);
        const meta=db.prepare('INSERT INTO metadata VALUES(?,?)');
        meta.run('format','1');meta.run('document',JSON.stringify(source));meta.run('sop_sha256',shardDigest);
        meta.run('rdf_occurrence_sha256',occurrenceDigest);meta.run('coverage',coverage);meta.run('occurrences',String(accounting.quads));
        const checkStart=performance.now();
        if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('RDF SQLite quick check failed');
        return {...accounting,bytes:bytes(db),ingestMs,indexMs,checkMs:ms(checkStart)};
    }finally{db.close();}
}
