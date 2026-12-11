import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {access,mkdir,mkdtemp,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {prepareIndex,predicates,releaseFormat} from './index.mjs';
import {decodeShard,encodeShard} from './wires.mjs';

const ref=id=>({$ref:id});
const digest=buffer=>createHash('sha256').update(buffer).digest('hex');
const fileDigest=async path=>{
    const hash=createHash('sha256');
    for await(const bytes of createReadStream(path))hash.update(bytes);
    return hash.digest('hex');
};
const queryFiles={properties:'query.rq',vocabulary:'vocabulary.rq','direct-claims':'direct-claims.rq'};

async function readSources(input,pin){
    const intake=JSON.parse(await readFile(join(input,'intake.json'),'utf8'));
    const mapping=JSON.parse(await readFile(join(input,'direct-claims-intake.json'),'utf8'));
    const publisher=intake.publisher, license=intake.license;
    if(publisher!=='Wikidata Query Service'||intake.endpoint!=='https://query.wikidata.org/sparql'||license!=='CC0-1.0'||mapping.license!==license)
        throw Error('Unexpected source publisher or license');
    const sources=[];
    for(const [name,queryFile] of Object.entries(queryFiles)){
        const record=name==='direct-claims'?mapping:intake.files[name];
        const query=await readFile(join(input,queryFile),'utf8');
        const bytes=await readFile(join(input,name+'.json'));
        if(!record||bytes.length!==record.bytes||digest(bytes)!==record.sha256)throw Error('Source checksum mismatch for '+name);
        const expected=pin?.get(name);
        if(pin&&(!expected||expected.digest!==record.sha256||expected.bytes!==record.bytes||
            expected.rows!==record.rows||expected.query_digest!==digest(query)))throw Error('Pinned vocabulary input mismatch for '+name);
        const document=JSON.parse(bytes);
        const vars=document.head.vars,rows=document.results.bindings;
        if(!Array.isArray(vars)||!vars.includes('property')||vars.some(key=>!/^[a-zA-Z][a-zA-Z0-9_]*$/u.test(key))||
            new Set(vars).size!==vars.length||rows.length!==record.rows||
            rows.some(row=>Object.keys(row).some(key=>!vars.includes(key))))throw Error('Source column or count mismatch for '+name);
        const properties=new Set(rows.map(row=>row.property?.value)).size;
        if(record.properties!==undefined&&properties!==record.properties)throw Error('Source property count mismatch for '+name);
        if(name==='direct-claims'&&query.trim()!==record.query.trim())throw Error('Direct claim query provenance mismatch');
        const descriptor={name,sha256:record.sha256,bytes:record.bytes,rows:record.rows,properties,publisher,license,
            query,querySha256:digest(query),headers:vars,url:intake.endpoint+'?'+new URLSearchParams({query,format:'json'}),
            retrievedAt:record.retrievedAt??record.acquiredAt??null};
        sources.push({descriptor,rows});
    }
    return {sources,missingConstraints:intake.files.constraints?.error??'No complete constraints export supplied.'};
}

function manifest({release,inputs,shards,packedDigest,dbBytes,counts,schemaDigest}){
    return serializeCircuit([
        {id:ref('release'),type:'wd-property-pack.release',release,format:releaseFormat,
            coverage:'Three live query results acquired separately. They are not an atomic Wikidata snapshot.',
            constraints:'unavailable',constraint_detail:inputs.missingConstraints,
            database:'properties.sqlite',database_digest:packedDigest,database_bytes:dbBytes,schema_digest:schemaDigest,
            ...counts},
        ...inputs.sources.map(({descriptor:{name,headers,retrievedAt,sha256,querySha256,...source}})=>({
            id:ref('source_'+name),type:'wd-property-pack.export',name,...source,digest:sha256,query_digest:querySha256,headers:headers.join(' '),
            ...(retrievedAt&&{acquired_at:retrievedAt})})),
        ...shards.map(({name,sha256,...shard},index)=>({id:ref('shard_'+(index+1)),type:'wd-property-pack.shard',source:ref('source_'+name),...shard,digest:sha256})),
    ]);
}

export async function buildPropertyVocabulary({input,output,checker,chunkSize=1024,
    sourceManifest=new URL('source-intake.sop',import.meta.url)}){
    if(!Number.isSafeInteger(chunkSize)||chunkSize<1||chunkSize>4096)throw TypeError('A shard needs 1–4096 rows');
    input=resolve(input);
    output=resolve(output);
    await mkdir(dirname(output),{recursive:true});
    if(await access(output).then(()=>true,()=>false))throw Error('Output already exists');
    const stage=await mkdtemp(join(dirname(output),'.'+basename(output)+'-'));
    let db;
    try{
        const schema=await readFile(new URL('schema.sop',import.meta.url),'utf8');
        const schemaDigest=digest(schema);
        const upstream=await import(checker??new URL('../../../soplang-nlu/lib/schema.mjs',import.meta.url));
        assert.deepEqual(upstream.checkSchema(schema),[]);
        const validator=upstream.loadSchema(schema);
        let pin;
        if(sourceManifest){
            const pinned=await readFile(sourceManifest,'utf8');
            assert.deepEqual(upstream.checkCircuit(pinned,validator),[]);
            pin=new Map(parseSop(pinned).wires.map(row=>[row.name,row]));
            if(pin.size!==Object.keys(queryFiles).length)throw Error('Expected one pinned export per source');
        }
        const inputs=await readSources(input,pin);
        const release=digest(JSON.stringify([schemaDigest,chunkSize,inputs.missingConstraints,inputs.sources.map(row=>row.descriptor)]));
        const target=join(stage,'properties.sqlite');
        const shards=[];
        await writeFile(join(stage,'schema.sop'),schema);
        db=new DatabaseSync(target);
        db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;');
        const index=prepareIndex(db);
        let totalWires=0;
        for(const [number,{descriptor,rows}] of inputs.sources.entries()){
            const sourceId=number+1;
            index.addSource(sourceId,descriptor);
            for(let offset=0;offset<rows.length;offset+=chunkSize){
                const sourceRows=rows.slice(offset,offset+chunkSize);
                const text=encodeShard(sourceRows,descriptor,offset);
                const file=descriptor.name+'-'+String(offset/chunkSize+1).padStart(4,'0')+'.sop.gz';
                const compressed=gzipSync(text,{level:9});
                await writeFile(join(stage,file),compressed);
                const actual=await readFile(join(stage,file));
                assert.equal(digest(actual),digest(compressed));
                const canonical=gunzipSync(actual).toString('utf8');
                assert.deepEqual(upstream.checkCircuit(canonical,validator),[],file);
                const decoded=decodeShard(canonical,descriptor,offset);
                assert.deepEqual(decoded.rows,sourceRows,file);
                db.exec('BEGIN');
                decoded.rows.forEach((binding,at)=>index.insert(sourceId,descriptor.name,offset+at+1,binding));
                db.exec('COMMIT');
                shards.push({name:descriptor.name,file,sha256:digest(actual),bytes:actual.length,
                    first:offset+1,rows:decoded.rows.length,wires:decoded.wires});
                totalWires+=decoded.wires;
            }
        }
        const entries=db.prepare('SELECT source,ordinal,binding FROM bindings ORDER BY source,ordinal');
        let exported=0;
        for(const item of entries.iterate()){
            assert.deepEqual(JSON.parse(item.binding),inputs.sources[item.source-1].rows[item.ordinal-1]);
            exported++;
        }
        assert.equal(exported,inputs.sources.reduce((sum,row)=>sum+row.rows.length,0));
        const lookup=(sql,...args)=>Number(db.prepare(sql).get(...args).n);
        const counts={
            source_rows:exported,sop_wires:totalWires,properties:lookup('SELECT count(*) n FROM properties'),
            statements:lookup('SELECT count(*) n FROM statements'),
            distinct_statements:lookup('SELECT count(*) n FROM (SELECT DISTINCT property,predicate,value,kind,language,datatype FROM statements)'),
            missing_direct_claim:lookup("SELECT count(*) n FROM properties p WHERE NOT EXISTS(SELECT 1 FROM statements s WHERE s.property=p.id AND s.predicate=? AND s.kind='uri')",predicates.directClaim),
            unresolved_property_references:lookup("SELECT count(DISTINCT s.value) n FROM statements s LEFT JOIN properties p ON p.iri=s.value WHERE s.kind='uri' AND s.value GLOB 'http://www.wikidata.org/entity/P[0-9]*' AND p.id IS NULL"),
            compressed_sop_bytes:shards.reduce((sum,shard)=>sum+shard.bytes,0),shards:shards.length,
        };
        const meta=db.prepare('INSERT INTO meta VALUES (?,?)');
        for(const [key,value] of Object.entries({format:releaseFormat,release,counts,schemaDigest,missingConstraints:inputs.missingConstraints}))
            meta.run(key,JSON.stringify(value));
        assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
        assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
        const dbBytes=db.prepare('PRAGMA page_count').get().page_count*db.prepare('PRAGMA page_size').get().page_size;
        db.close();
        db=null;
        const packedDigest=await fileDigest(target);
        const releaseSchema=await readFile(new URL('release-schema.sop',import.meta.url),'utf8');
        assert.deepEqual(upstream.checkSchema(releaseSchema),[]);
        const releaseText=manifest({release,inputs,shards,packedDigest,dbBytes,counts,schemaDigest});
        assert.deepEqual(upstream.checkCircuit(releaseText,upstream.loadSchema(releaseSchema)),[]);
        await writeFile(join(stage,'release-schema.sop'),releaseSchema);
        await writeFile(join(stage,'release.sop'),releaseText);
        await rename(stage,output);
        return {release,counts,dbBytes,dbDigest:packedDigest,root:output};
    }catch(error){
        if(db)db.close();
        await rm(stage,{recursive:true,force:true});
        throw error;
    }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
    const [input,output,checker]=process.argv.slice(2);
    if(!input||!output)throw Error('Usage: node build.mjs INPUT_DIRECTORY OUTPUT_DIRECTORY [UPSTREAM_SCHEMA_MJS]');
    console.log(JSON.stringify(await buildPropertyVocabulary({input,output,
        ...(checker&&{checker:pathToFileURL(resolve(checker))})}),null,2));
}
