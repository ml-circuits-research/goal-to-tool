import {createReadStream} from 'node:fs';
import {mkdir,mkdtemp,open,readFile,rename,rm,stat,statfs,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {DataFactory,StreamParser} from 'n3';
import {createShard,documentWire,rdfTerm,rdfSchemaUrl,ref,contentHash} from './rdf-wires.mjs';
import {openZip,zipEntries,entryStream,writeShardsZip} from './zip.mjs';
import {buildRdfDatabase} from './rdf-sqlite.mjs';
import {serializeCircuit} from '../../lib/sop.mjs';

const sha=value=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const filename=value=>typeof value==='string'&&/^[A-Za-z0-9._-]+$/u.test(value)&&!['.','..'].includes(value);
const byteLength=value=>Buffer.byteLength(value);
const now=start=>Math.round(performance.now()-start);
const gib=1024**3;

async function hashFile(path){
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(path))hash.update(chunk);
    return hash.digest('hex');
}
async function ensureCapacity(path,reserve){
    const info=await statfs(path);
    if(info.bsize*info.bavail<reserve)throw Error('RDF import reached its disk reserve');
}
function renderer(source,locale){
    const originalLanguages=new WeakMap();
    let anonymous=0;
    const factory={...DataFactory,
        blankNode:id=>DataFactory.blankNode(id??'anon'+(++anonymous)),
        literal(value,datatype){
            const term=DataFactory.literal(value,datatype);
            if(typeof datatype==='string'&&datatype!==term.language)originalLanguages.set(term,datatype);
            return term;
        }
    };
    const parser=new StreamParser({format:'turtlestar',blankNodePrefix:'explicit_',factory,
        ...(locale&&{baseIRI:locale})});
    return {parser,originalLanguages,assembler:createShard(source)};
}

async function importComponent(component,path,{out,reserve,verifyShard,limit,indexMode}){
    if(!filename(component.name)||!filename(component.archive)||!sha(component.sha256)||
        !Number.isSafeInteger(component.bytes)||component.bytes<1)
        throw Error('Invalid RDF source component');
    if((await stat(path)).size!==component.bytes||await hashFile(path)!==component.sha256)
        throw Error('RDF archive failed its pinned checksums: '+component.archive);
    const zip=await openZip(path);
    const componentOutput=join(out,component.name);
    await mkdir(componentOutput);
    let result;
    try{
        if(zip.entryCount!==1)throw Error('RDF component archive must contain exactly one source entry');
        for await(const entry of zipEntries(zip)){
            if(!filename(entry.fileName)||!entry.fileName.endsWith('.ttl')||
                component.entry!==undefined&&entry.fileName!==component.entry)throw Error('Unexpected Turtle entry');
            const baseIRI=component.baseIRI;
            if(baseIRI!==undefined&&(typeof baseIRI!=='string'||byteLength(baseIRI)>4096||
                !/^[a-z][a-z0-9+.-]*:/iu.test(baseIRI)))throw Error('Invalid explicit RDF base IRI');
            const source={identity:contentHash(JSON.stringify([component.name,component.origin,component.release,
                component.sha256,entry.fileName,baseIRI??null])),component:component.name,archive:component.archive,
                entry:entry.fileName,digest:component.sha256,origin:component.origin,release:component.release,
                publisher:component.publisher,license:component.license,...(baseIRI!==undefined&&{base_iri:baseIRI})};
            if([source.origin,source.release,source.publisher,source.license].some(value=>
                typeof value!=='string'||!value||byteLength(value)>4096))throw Error('Missing RDF source attribution');
            const {parser,assembler,originalLanguages}=renderer(source,baseIRI);
            const stream=await entryStream(zip,entry);
            const forward=error=>parser.destroy(error);
            stream.on('error',forward);
            const canonicalHash=createHash('sha256'), occurrenceHash=createHash('sha256');
            let quads=0,wires=0,part=0,shards=0,rawSopBytes=0,covered='complete';
            const parts=[];
            let archive;
            async function flush(){
                const shard=assembler.drain();
                if(!shard)return;
                verifyShard(shard.text);
                if(!archive){
                    await ensureCapacity(out,reserve);
                    parts.push('part-'+String(++part).padStart(5,'0')+'.zip');
                    archive=writeShardsZip(join(componentOutput,parts.at(-1)));
                }
                await archive.add('shard-'+String(++shards).padStart(9,'0')+'.sop',shard.text);
                canonicalHash.update(shard.text);
                wires+=shard.wires;
                rawSopBytes+=shard.bytes;
                if(shards%512===0){await archive.close();archive=undefined;}
            }
            const begin=performance.now();
            try{
                for await(const triple of stream.pipe(parser)){
                    if(quads>=limit){covered='prefix';break;}
                    if(triple.graph.termType!=='DefaultGraph')throw Error('Named graphs are outside this Turtle import profile');
                    const ordinal=++quads;
                    const terms=[triple.subject,triple.predicate,triple.object].map(term=>rdfTerm(term,originalLanguages));
                    occurrenceHash.update(JSON.stringify(terms)+'\n');
                    if(!assembler.add(ordinal,terms)){await flush();assembler.add(ordinal,terms);}
                }
                await flush();
                if(archive){await archive.close();archive=undefined;}
            }finally{
                stream.unpipe(parser);
                stream.destroy();
                parser.destroy();
                if(archive)await archive.abort();
            }
            const parseAndPackMs=now(begin), digest=canonicalHash.digest('hex'), occurrenceDigest=occurrenceHash.digest('hex');
            const componentText=serializeCircuit([documentWire(source),{id:ref('inventory'),type:'rdf-import.component',
                document:ref('document'),coverage:covered,quads,wires,parts:parts.length,digest,occurrence_digest:occurrenceDigest}]);
            verifyShard(componentText);
            await writeFile(join(componentOutput,'manifest.sop'),componentText);
            await ensureCapacity(out,reserve);
            const database=await buildRdfDatabase(join(componentOutput,'knowledge.sqlite'),
                {directory:componentOutput,parts,source,shardDigest:digest,occurrenceDigest,verifyShard,coverage:covered,reserve,indexMode});
            if(database.quads!==quads)throw Error('SOP and SQLite occurrence count diverged');
            await ensureCapacity(out,reserve);
            const compressedSopBytes=(await Promise.all(parts.map(file=>stat(join(componentOutput,file)))))
                .reduce((sum,row)=>sum+row.size,0);
            result={component:component.name,coverage:covered,inputBytes:entry.uncompressedSize,quads,wires,
                shards,parts:parts.length,digest,occurrenceDigest,rawSopBytes,compressedSopBytes,parseAndPackMs,database};
        }
    }finally{zip.close();}
    if(!result)throw Error('RDF archive had no source entry');
    return result;
}

export async function importRdf({components,input,output,schemaChecker,reserve=25*gib,limit=1_000_000,indexMode='bulk'}){
    if(!Array.isArray(components)||!components.length||new Set(components.map(row=>row.name)).size!==components.length||
        !Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(reserve)||reserve<0||!['bulk','online'].includes(indexMode))
        throw Error('Invalid RDF import configuration');
    const {checkCircuit,checkSchema,loadSchema}=await import(pathToFileURL(resolve(schemaChecker)).href);
    const schema=await readFile(rdfSchemaUrl,'utf8');
    const defects=checkSchema(schema);
    if(defects.length)throw Error('Invalid RDF SOP schema: '+JSON.stringify(defects[0]));
    const registry=loadSchema(schema);
    function verifyShard(text){
        const findings=checkCircuit(text,registry);
        if(findings.length)throw Error('Invalid RDF SOP circuit: '+JSON.stringify(findings[0]));
    }
    const destination=resolve(output);
    const assertAbsent=async()=>stat(destination).then(()=>{throw Error('RDF import destination already exists');},
        error=>{if(error.code!=='ENOENT')throw error;});
    await assertAbsent();
    const lockPath=destination+'.import-lock';
    const lock=await open(lockPath,'wx');
    let staging;
    try{
        await ensureCapacity(dirname(destination),reserve);
        staging=await mkdtemp(join(dirname(destination),'.rdf-import-'));
        await writeFile(join(staging,'schema.sop'),schema);
        const reports=[];
        for(const component of components)reports.push(await importComponent(component,join(input,component.archive),
            {out:staging,reserve,verifyShard,indexMode,limit:component.complete?Number.MAX_SAFE_INTEGER:limit}));
        await assertAbsent();
        await rename(staging,destination);
        return reports;
    }finally{
        try{if(staging)await rm(staging,{recursive:true,force:true});}
        finally{await lock.close();await rm(lockPath,{force:true});}
    }
}

export function yagoComponents(intake){
    const release='YAGO '+intake.release;
    const list=['schema','taxonomy','facts','labels','meta'];
    return list.map(name=>{
        const archive='yago-4.6-'+name+'.zip';
        const entry=intake.files[archive];
        return {name,archive,entry:'yago-'+name+'.ttl',bytes:entry.bytes,sha256:entry.sha256,
            origin:entry.url,publisher:intake.publisher,release,license:intake.license.id,complete:name==='schema'};
    });
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
    const [source,output,schemaChecker,count,indexMode='bulk']=process.argv.slice(2);
    if(!source||!output||!schemaChecker)throw Error('Usage: node import-rdf.mjs YAGO_SOURCE_DIR OUTPUT_DIR SOPLANG_SCHEMA_MODULE [PILOT_QUADS] [bulk|online]');
    const limit=count===undefined?1_000_000:Number(count);
    if(limit>1_000_000)throw Error('The YAGO CLI is a pilot, capped at one million quads per large component');
    const intake=JSON.parse(await readFile(join(source,'intake.json'),'utf8'));
    console.log(JSON.stringify(await importRdf({components:yagoComponents(intake),input:source,output,schemaChecker,limit,indexMode}),null,2));
}
