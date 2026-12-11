import assert from 'node:assert/strict';
import test from 'node:test';
import {access,mkdtemp,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {zipSync} from 'fflate';
import {createRdfDictionary,dictionarySchema} from '../tools/knowledge-import/rdf-dictionary.mjs';
import {importRdf} from '../tools/knowledge-import/import-rdf.mjs';
import {decodeShard,contentHash,createShard} from '../tools/knowledge-import/rdf-wires.mjs';
import {openZip,zipEntries,entryStream,readBounded} from '../tools/knowledge-import/zip.mjs';

const checker=process.env.SOP_GRAPH_UPSTREAM_SCHEMA??fileURLToPath(new URL('../../soplang-nlu/lib/schema.mjs',import.meta.url));
const available=process.env.SOP_GRAPH_UPSTREAM_SCHEMA||await access(checker).then(()=>true,()=>false);
const integration={skip:!available&&'The upstream SOP checker checkout is unavailable'};
const ep='urn:source:';
const date='http://www.w3.org/2001/XMLSchema#date';
const gy='http://www.w3.org/2001/XMLSchema#gYear';
const rdfLang='http://www.w3.org/1999/02/22-rdf-syntax-ns#langString';
const prefix='@prefix e: <'+ep+'> .\n';
async function component(dir,name,turtle){
    const archive=name+'.zip',entry=name+'.ttl';
    const bytes=zipSync({[entry]:Buffer.from(prefix+turtle)},{mtime:new Date(2000,0,1)});
    await writeFile(join(dir,archive),bytes);
    return {name,archive,entry,bytes:bytes.length,sha256:contentHash(bytes),origin:'https://example.test/'+archive,
        publisher:'RDF test authors',release:'1',license:'CC-BY-4.0'};
}
async function inspect(directory,componentName){
    const dir=join(directory,componentName);
    const zip=await openZip(join(dir,'part-00001.zip'));
    const items=[];
    try{
        for await(const entry of zipEntries(zip)){
            const raw=await readBounded(await entryStream(zip,entry),300_000);
            const decoded=decodeShard(raw.toString('utf8'));
            assert.ok(decoded.wires<=2000);
            items.push(decoded);
        }
    }finally{zip.close();}
    return items;
}
const iri=name=>['iri',ep+name];

test('streamed RDF-star SOP and SQLite conserve duplicate, scoped, typed and quoted terms',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-import-test-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const a=await component(directory,'one',String.raw`
_:scope e:tag "Mélange \"de\" \\ mots"@Fr-CA .
_:scope e:tag "Mélange \"de\" \\ mots"@fr-ca .
_:scope e:tag "Mélange \"de\" \\ mots"@fr-ca .
e:item e:amount "+01.230"^^e:UnknownUnit .
e:item e:year "1974"^^<http://www.w3.org/2001/XMLSchema#gYear> .
e:item e:date "1974-02-09+05:30"^^<http://www.w3.org/2001/XMLSchema#date> .
<< e:item e:unasserted _:scope >> e:date "-0042-03-10"^^<http://www.w3.org/2001/XMLSchema#date> .
e:list e:value ( _:scope [ e:key e:entry ] ) .
e:item <http://www.w3.org/2000/01/rdf-schema#label> "  Chêne  rouge " @FR .
`);
    const b=await component(directory,'two','_:scope e:tag "Unrelated document" .');
    const outputs=['first','second'].map(name=>join(directory,name));
    for(const output of outputs){
        const reports=await importRdf({components:[a,b],input:directory,output,schemaChecker:checker,reserve:0});
        assert.deepEqual(reports.map(item=>[item.component,item.coverage,item.quads]),[['one','complete',14],['two','complete',1]]);
    }
    for(const source of ['one','two'])for(const filename of ['manifest.sop','part-00001.zip','knowledge.sqlite'])
        assert.deepEqual(await readFile(join(outputs[0],source,filename)),await readFile(join(outputs[1],source,filename)));
    const [one]=await inspect(outputs[0],'one'), [two]=await inspect(outputs[0],'two');
    assert.notEqual(one.source.identity,two.source.identity);
    assert.deepEqual(one.quads[0].triple,[['blank','explicit_scope'],iri('tag'),
        ['literal','Mélange "de" \\ mots',rdfLang,'fr-ca','Fr-CA']]);
    assert.deepEqual(one.quads[1].triple,one.quads[2].triple);
    assert.deepEqual(one.quads[3].triple[2],['literal','+01.230',ep+'UnknownUnit','','']);
    assert.deepEqual(one.quads[4].triple[2],['literal','1974',gy,'','']);
    assert.deepEqual(one.quads[5].triple[2],['literal','1974-02-09+05:30',date,'','']);
    assert.deepEqual(one.quads[6].triple,[['quoted',iri('item'),iri('unasserted'),['blank','explicit_scope']],
        iri('date'),['literal','-0042-03-10',date,'','']]);
    assert.ok(one.quads.every(row=>row.triple[1][1]!==ep+'unasserted'));
    const db=new DatabaseSync(join(outputs[0],'one','knowledge.sqlite'),{readOnly:true});
    const other=new DatabaseSync(join(outputs[0],'two','knowledge.sqlite'),{readOnly:true});
    try{
        const first=db.prepare('SELECT subject,predicate,object FROM occurrence WHERE ordinal=1').get();
        const second=db.prepare('SELECT subject,predicate,object FROM occurrence WHERE ordinal=2').get();
        assert.deepEqual(first,second);
        assert.deepEqual(db.prepare('SELECT ordinal FROM spelling').all().map(row=>row.ordinal),[1,14]);
        const blank=(con,identity)=>createRdfDictionary(con,{identity}).unpack(
            con.prepare("SELECT id FROM term WHERE kind=2 AND lexical='explicit_scope'").get().id);
        assert.deepEqual(blank(db,one.source.identity),['blank',one.source.identity,'explicit_scope']);
        assert.deepEqual(blank(other,two.source.identity),['blank',two.source.identity,'explicit_scope']);
        const dictionary=createRdfDictionary(db,one.source);
        const quotedId=db.prepare('SELECT subject FROM occurrence WHERE ordinal=7').get().subject;
        assert.equal(dictionary.find(['quoted',iri('item'),iri('unasserted'),['blank',one.source.identity,'explicit_scope']]),quotedId);
        assert.equal(dictionary.find(['quoted',iri('item'),iri('unasserted'),['blank',two.source.identity,'explicit_scope']]),undefined);
        assert.deepEqual(dictionary.unpack(quotedId),['quoted',iri('item'),iri('unasserted'),
            ['blank',one.source.identity,'explicit_scope']]);
        assert.match(db.prepare('EXPLAIN QUERY PLAN SELECT ordinal FROM occurrence WHERE subject=? AND predicate=?')
            .get(first.subject,first.predicate).detail,/occurrence_forward/u);
        assert.match(db.prepare('EXPLAIN QUERY PLAN SELECT ordinal FROM occurrence WHERE object=? AND predicate=?')
            .get(first.object,first.predicate).detail,/occurrence_reverse/u);
        const label='SELECT ordinal FROM label WHERE normalized=? AND language=?';
        assert.equal(db.prepare(label).get('chêne rouge','fr').ordinal,14);
        assert.match(db.prepare('EXPLAIN QUERY PLAN '+label).get('chêne rouge','fr').detail,/PRIMARY KEY/u);
        assert.equal(db.prepare('SELECT count(*) AS n FROM occurrence').get().n,14);
    }finally{db.close();other.close();}
});

test('prefix pilot scope and failed source validation cannot publish a complete pack',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-import-limit-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const source=await component(directory,'count','e:a e:b e:c . e:d e:e e:f .');
    const output=join(directory,'pack');
    const options={input:directory,output,schemaChecker:checker,reserve:0,limit:1,components:[source]};
    const [report]=await importRdf(options);
    assert.equal(report.coverage,'prefix');
    assert.equal(report.quads,1);
    const db=new DatabaseSync(join(output,'count','knowledge.sqlite'),{readOnly:true});
    try{assert.equal(db.prepare("SELECT value FROM metadata WHERE key='coverage'").get().value,'prefix');}
    finally{db.close();}
    await assert.rejects(importRdf({...options,output:join(directory,'reserve-pack'),reserve:Number.MAX_SAFE_INTEGER}),/disk reserve/u);
    await assert.rejects(importRdf({...options,output:join(directory,'hash-pack'),components:[{...source,sha256:'0'.repeat(64)}]}),
        /pinned checksums/u);
    await assert.rejects(importRdf(options),/already exists/u);
    const bad=await component(directory,'bad','e:g { e:a e:b e:c . }');
    await assert.rejects(importRdf({...options,output:join(directory,'bad-pack'),components:[bad]}),/Expected entity/u);
    assert.ok(!(await readdir(directory)).some(name=>name==='bad-pack'||name.startsWith('.rdf-import-')));
    const shard=createShard({identity:'test',component:'count',archive:'test.zip',entry:'test.ttl',digest:'pinned',
        origin:'https://example.test/',release:'1',publisher:'Fixture',license:'CC-BY-4.0'},{maxWires:5});
    assert.ok(shard.add(1,['a','b','c'].map(iri)));
    assert.equal(shard.add(2,['d','e','f'].map(iri)),false);
    assert.equal(shard.drain().wires,5);
});

test('dictionary lookup treats a digest bucket as a hint and checks full structural identity',()=>{
    const db=new DatabaseSync(':memory:');
    try{
        db.exec(dictionarySchema);
        const dictionary=createRdfDictionary(db,{identity:'one-document'});
        const first=dictionary.intern(iri('Alpha'));
        const alternative=dictionary.intern(iri('Beta'));
        const hash=db.prepare('SELECT digest FROM term_key WHERE term=?').get(first).digest;
        db.prepare('INSERT INTO term_key VALUES(?,?)').run(hash,alternative);
        const reopened=createRdfDictionary(db,{identity:'one-document'});
        assert.equal(reopened.find(iri('Alpha')),first);
        assert.equal(reopened.find(iri('Beta')),alternative);
        assert.equal(reopened.intern(iri('Alpha')),first);
        assert.equal(db.prepare('SELECT count(*) AS n FROM term').get().n,2);
        const embedded=['literal','A\0B','http://www.w3.org/2001/XMLSchema#string','',''];
        const exact=reopened.intern(embedded);
        assert.equal(reopened.find(embedded),exact);
        assert.deepEqual(reopened.unpack(exact),embedded);
    }finally{db.close();}
});

test('explicit base IRIs bind document provenance and differently resolved relative terms',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-import-base-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const componentSource=await component(directory,'relative','<subject> e:predicate <object> .');
    const artifacts=[];
    for(const suffix of ['one','two']){
        const output=join(directory,suffix);
        const baseIRI='https://example.test/'+suffix+'/';
        await importRdf({components:[{...componentSource,baseIRI}],input:directory,output,schemaChecker:checker,reserve:0});
        const [shard]=await inspect(output,'relative');
        assert.equal(shard.source.base_iri,baseIRI);
        assert.deepEqual(shard.quads[0].triple,[['iri',baseIRI+'subject'],iri('predicate'),['iri',baseIRI+'object']]);
        artifacts.push(shard);
    }
    assert.equal(artifacts[0].source.digest,artifacts[1].source.digest);
    assert.notEqual(artifacts[0].source.identity,artifacts[1].source.identity);
    await assert.rejects(importRdf({components:[componentSource],input:directory,output:join(directory,'unresolved'),
        schemaChecker:checker,reserve:0}),/relative IRI/u);
});

test('online and bulk indexing preserve identical validated rows and bounded transaction settings',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-import-online-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const componentSource=await component(directory,'seed',Array.from({length:10000},(_,index)=>
        'e:owner'+index+' e:predicate "value'+index+'" .').join('\n'));
    const states=[];
    for(const indexMode of ['bulk','online']){
        const output=join(directory,indexMode);
        const [report]=await importRdf({components:[componentSource],input:directory,output,schemaChecker:checker,
            reserve:0,indexMode,limit:5000});
        const dir=join(output,'seed');
        const db=new DatabaseSync(join(dir,'knowledge.sqlite'),{readOnly:true});
        try{
            const snapshot=db.prepare("SELECT key,value FROM metadata ORDER BY key").all();
            states.push({snapshot,rows:db.prepare('SELECT * FROM occurrence ORDER BY ordinal').all(),
                sop:await readFile(join(dir,'part-00001.zip'))});
            assert.match(db.prepare('EXPLAIN QUERY PLAN SELECT ordinal FROM occurrence WHERE subject=? AND predicate=?')
                .get(1,2).detail,/occurrence_forward/u);
            assert.match(db.prepare('EXPLAIN QUERY PLAN SELECT ordinal FROM occurrence WHERE object=? AND predicate=?')
                .get(4,2).detail,/occurrence_reverse/u);
        }finally{db.close();}
        if(indexMode==='online'){
            assert.ok(report.database.storage.maxTransactionQuads<=4096);
            assert.ok(report.database.storage.maxTransactionInputBytes<=8*1024**2);
            assert.ok(report.database.storage.transactions>=2);
            assert.equal(report.database.tempStore,'memory');
        }
    }
    assert.deepEqual(states[0],states[1]);
});
