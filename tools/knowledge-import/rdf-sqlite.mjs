import {closeSync,openSync,rmSync,statSync,statfsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {dirname,join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {decodeShard} from './rdf-wires.mjs';
import {createRdfDictionary,dictionarySchema,losslessText} from './rdf-dictionary.mjs';
import {openZip,zipEntries,entryStream,readBounded} from './zip.mjs';

const labelPredicates=new Set([
    'http://www.w3.org/2000/01/rdf-schema#label',
    'http://schema.org/alternateName','https://schema.org/alternateName',
    'http://www.w3.org/2004/02/skos/core#prefLabel','http://www.w3.org/2004/02/skos/core#altLabel'
]);
const normalized=value=>value.normalize('NFC').trim().toLowerCase().replace(/\s+/gu,' ');
const bytes=db=>db.prepare('PRAGMA page_count').get().page_count*db.prepare('PRAGMA page_size').get().page_size;
const ms=start=>Math.round(performance.now()-start);
const mib=1024**2;
const transactionQuads=4096;
const transactionInputBytes=8*mib;
const journalCheckpoint=64*mib;
const onlineHeadroom=128*mib;
const occurrenceIndexes=`
    CREATE INDEX occurrence_forward ON occurrence(subject,predicate,ordinal);
    CREATE INDEX occurrence_reverse ON occurrence(object,predicate,ordinal);
`;

export async function buildRdfDatabase(path,{directory,parts,source,shardDigest,occurrenceDigest,verifyShard,coverage,reserve,indexMode='bulk'}){
    if(!['bulk','online'].includes(indexMode))throw Error('Unsupported RDF SQLite index mode');
    const online=indexMode==='online';
    closeSync(openSync(path,'wx'));
    let db, complete=false;
    const accounting={quads:0,terms:0,labels:0,quoted:0,spellingForms:0,payloadBytes:0};
    const start=performance.now();
    const storage={peakDatabaseAndJournalBytes:0,peakJournalBytes:0,transactions:0,maxTransactionQuads:0,maxTransactionInputBytes:0};
    let pendingQuads=0,pendingBytes=0,active=false;
    const signature=createHash('sha256'), logical=createHash('sha256');
    function ensureCapacity(additional=0){
        const fs=statfsSync(dirname(path));
        if(fs.bavail*fs.bsize<reserve+additional)throw Error('RDF SQLite build reached its disk reserve');
    }
    function measureStorage(){
        const database=statSync(path).size;
        const journal=statSync(path+'-journal',{throwIfNoEntry:false})?.size??0;
        storage.peakJournalBytes=Math.max(storage.peakJournalBytes,journal);
        storage.peakDatabaseAndJournalBytes=Math.max(storage.peakDatabaseAndJournalBytes,database+journal);
        return journal;
    }
    function begin(){
        ensureCapacity(online?onlineHeadroom:8*mib);
        db.exec('BEGIN');
        active=true;
    }
    function flush(){
        if(!active)return;
        measureStorage();
        db.exec('COMMIT');
        measureStorage();
        storage.transactions++;
        storage.maxTransactionQuads=Math.max(storage.maxTransactionQuads,pendingQuads);
        storage.maxTransactionInputBytes=Math.max(storage.maxTransactionInputBytes,pendingBytes);
        pendingQuads=0;
        pendingBytes=0;
        active=false;
    }
    try{
        db=new DatabaseSync(path);
        db.exec(`
            PRAGMA journal_mode=DELETE;
            PRAGMA temp_store=${online?'MEMORY':'FILE'};
            PRAGMA cache_size=-65536;
            PRAGMA user_version=2;
            CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL) WITHOUT ROWID;
            ${dictionarySchema}
            CREATE TABLE occurrence(ordinal INTEGER PRIMARY KEY,subject INTEGER NOT NULL,predicate INTEGER NOT NULL,object INTEGER NOT NULL);
            CREATE TABLE spelling(ordinal INTEGER PRIMARY KEY,terms TEXT NOT NULL);
            CREATE TABLE label(normalized TEXT NOT NULL,language TEXT NOT NULL,subject INTEGER NOT NULL,ordinal INTEGER NOT NULL,
                PRIMARY KEY(normalized,language,subject,ordinal)) WITHOUT ROWID;
        `);
        const setupIndexStart=performance.now();
        if(online)db.exec(occurrenceIndexes);
        const setupIndexMs=ms(setupIndexStart);
        const dictionary=createRdfDictionary(db,source);
        const occurrence=db.prepare('INSERT INTO occurrence VALUES(?,?,?,?)');
        const spelling=db.prepare('INSERT INTO spelling VALUES(?,?)');
        const label=db.prepare('INSERT INTO label VALUES(?,?,?,?)');
        function rawVariant(term){
            return term[0]==='literal'?term[3]!==term[4]:term[0]==='quoted'&&term.slice(1).some(rawVariant);
        }
        for(const part of parts){
            const zip=await openZip(join(directory,part));
            try{
                if(!online)begin();
                for await(const entry of zipEntries(zip)){
                    const text=(await readBounded(await entryStream(zip,entry),300_000)).toString('utf8');
                    verifyShard(text);
                    signature.update(text);
                    const decoded=decodeShard(text);
                    if(JSON.stringify(decoded.source)!==JSON.stringify(source))throw Error('Mismatched source identity in RDF shard');
                    // Pack boundaries and write batches are independent. Commit
                    // before the next shard would exceed either transaction cap.
                    const inputBytes=Buffer.byteLength(text);
                    if(online&&(decoded.quads.length>transactionQuads||inputBytes>transactionInputBytes))
                        throw Error('RDF SOP shard exceeds the online transaction bounds');
                    if(online&&active){
                        const journal=measureStorage();
                        if(pendingQuads+decoded.quads.length>transactionQuads||
                            pendingBytes+inputBytes>transactionInputBytes||journal>=journalCheckpoint)flush();
                        else ensureCapacity(onlineHeadroom);
                    }
                    if(!active)begin();
                    pendingBytes+=inputBytes;
                    pendingQuads+=decoded.quads.length;
                    for(const {ordinal,triple} of decoded.quads){
                        if(ordinal!==accounting.quads+1)throw Error('RDF occurrence order does not match source');
                        if(ordinal%4096===1)ensureCapacity(8*mib);
                        logical.update(JSON.stringify(triple)+'\n');
                        const ids=triple.map(dictionary.intern);
                        occurrence.run(ordinal,...ids);
                        const [subject,predicate,object]=triple;
                        if(subject[0]==='quoted'||object[0]==='quoted')accounting.quoted++;
                        if(triple.some(rawVariant)){
                            spelling.run(ordinal,JSON.stringify(triple));
                            accounting.spellingForms++;
                        }
                        if(object[0]==='literal'&&labelPredicates.has(predicate[1])&&normalized(object[1])){
                            label.run(losslessText(normalized(object[1])),object[3],ids[0],ordinal);
                            accounting.labels++;
                        }
                        accounting.quads++;
                    }
                }
                flush();
            }finally{zip.close();}
        }
        if(signature.digest('hex')!==shardDigest)throw Error('RDF shard digest mismatch');
        const logicalDigest=logical.digest('hex');
        if(occurrenceDigest!==undefined&&logicalDigest!==occurrenceDigest)throw Error('SOP changed an RDF term or occurrence');
        accounting.terms=dictionary.terms;
        accounting.payloadBytes=bytes(db);
        const ingestMs=ms(start), indexStart=performance.now();
        if(!online){
            // Bulk index construction sorts the entire member on disk.
            ensureCapacity(accounting.payloadBytes);
            db.exec(occurrenceIndexes);
        }
        const indexMs=online?setupIndexMs:ms(indexStart);
        const meta=db.prepare('INSERT INTO metadata VALUES(?,?)');
        meta.run('format','2');meta.run('document',JSON.stringify(source));meta.run('sop_sha256',shardDigest);
        meta.run('rdf_occurrence_sha256',logicalDigest);meta.run('coverage',coverage);meta.run('occurrences',String(accounting.quads));
        const checkStart=performance.now();
        if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('RDF SQLite quick check failed');
        measureStorage();
        const report={...accounting,bytes:bytes(db),ingestMs,indexMs,checkMs:ms(checkStart),indexMode,
            ...(online&&{onlineHeadroomBytes:onlineHeadroom,tempStore:'memory'}),storage};
        complete=true;
        return report;
    }finally{
        try{db?.close();}
        finally{if(!complete)rmSync(path,{force:true});}
    }
}
