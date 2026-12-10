import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';
import {createThinkingSession} from '../../../lib/thinking-session.mjs';
import {installIntentRoles} from '../../agenda-routing/catalog.mjs';
import {buildToolCatalog} from '../../../tools/default/catalog.mjs';
import {groundSchemaVocabulary,schemaVocabularyTools,schemaVocabularyTool,schemaVocabularyIntent} from '../index.mjs';
import {openNodeSchemaVocabulary} from '../node.mjs';
import {queries} from '../read.mjs';

const folder=resolve(process.env.SCHEMA_VOCABULARY_DIST??'dist');
const nativeFile=join(folder,'schema-vocabulary.sqlite');
const file=name=>readFile(join(folder,name));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const cases=[
    {term:'SoftwareApplication'},{term:'softwareapplication'},{term:'schema:DataType'},
    {term:'https://schema.org/SoftwareApplication',operation:'properties',inherited:true,maxItems:9},
    {term:'schema:softwareVersion',operation:'ancestors'},
    {term:'MusicAlbum',operation:'ancestors'},{term:'MedicalStudy',operation:'properties',maxItems:3},
    {term:'schema:FoodEvent',operation:'properties'},{term:'StupidType'},
    {term:'UserLikes'},{term:'archivecomponent'},{term:'schema:InStock'},{term:'geo:Feature'},
    {term:'not_a_schema_term_for_this_test'},{term:'schema:softwareVersion',operation:'properties'},
    {term:'Movie',operation:'literal',predicate:'rdfs:label'},
    {operation:'literal-matches',predicate:'rdfs:label',lexical:'Movie'}
];

test('built ZIP retains the full native SOP graph and cited relations',async()=>{
    const api=await import(pathToFileURL(join(folder,'schema-vocabulary.mjs')));
    const graph=await api.readSchemaVocabularyZip(await file('schema-vocabulary.zip'));
    assert.equal(graph.nodes.length,3259);
    assert.equal(graph.edges.length,11482);
    assert.equal(graph.wires,46671);
    assert.equal(graph.values,26898);
    assert.equal(graph.anchors,5031);
    const edge=graph.edges.find(row=>row.subject==='https://schema.org/SoftwareApplication'&&row.predicate==='rdfs:subClassOf');
    assert.equal(edge.target,'https://schema.org/CreativeWork');
    assert.equal(edge.resolved,true);
    assert.match(edge.targetWire,/^k\.schema-vocabulary\.iri\./u);
});

test('built native and staged browser drivers read identical data from exactly identical prebuilt SQLite bytes',async()=>{
    const api=await import(pathToFileURL(join(folder,'schema-vocabulary.mjs')));
    const [raw,gzip,wasmBinary]=await Promise.all(['schema-vocabulary.sqlite','schema-vocabulary.sqlite.gz','sql-wasm-browser.wasm'].map(file));
    const start=performance.now();
    const bytes=api.sqliteVocabularyBytes(gzip);
    const decompress=performance.now()-start;
    assert.equal(sha(bytes),sha(raw));
    const nativeStart=performance.now();
    const node=openNodeSchemaVocabulary(nativeFile);
    const nodeOpen=performance.now()-nativeStart;
    const wasmStart=performance.now();
    const wasm=await api.openBrowserSchemaVocabulary({database:bytes,wasmBinary});
    const wasmOpen=performance.now()-wasmStart;
    try {
        assert.deepEqual(node.accounting,wasm.accounting);
        for(const sample of cases) assert.deepEqual(node.read(sample),wasm.read(sample),JSON.stringify(sample));
        const timed=reader=>{
            const at=performance.now();
            for(let i=0;i<24;i++) for(const probe of cases) reader.read(probe);
            return performance.now()-at;
        };
        console.log(JSON.stringify({sqliteBytes:raw.length,gzipBytes:gzip.length,sqliteSha256:sha(raw),
            queries:cases.length,iterations:24,decompress,nodeOpen,wasmOpen,
            nodeQueries:timed(node),wasmQueries:timed(wasm)}));
    } finally {node.close();wasm.close();}
});

test('read operations use primary or covering SQLite indexes and return an actual native receipt',async()=>{
    const sqlite=new DatabaseSync(nativeFile,{readOnly:true});
    try {
        const expected={
            term:['https://schema.org/SoftwareApplication'],
            id:['schema:SoftwareApplication'],
            label:['softwareapplication'],
            forward:['https://schema.org/SoftwareApplication','rdfs:subClassOf',5],
            reverse:['schema:domainIncludes','https://schema.org/SoftwareApplication',5],
            literal:['https://schema.org/SoftwareApplication','rdfs:label',5],
            literalMatches:['rdfs:label','softwareapplication',5]
        };
        for(const [name,parameters] of Object.entries(expected)) {
            const details=sqlite.prepare('EXPLAIN QUERY PLAN '+queries[name]).all(...parameters).map(row=>row.detail);
            assert.ok(details.some(detail=>detail.startsWith('SEARCH')),name+': '+details.join(','));
            assert.ok(details.every(detail=>!detail.startsWith('SCAN')),name+': '+details.join(','));
        }
    } finally {sqlite.close();}
    const vocabulary=openNodeSchemaVocabulary(nativeFile);
    try {
        const routing=await readFile(new URL('../routing.sop',import.meta.url),'utf8');
        const original='@g semantic-goal.query name="softwareVersion" location="Schema.org"';
        const syntax=['@wh syntax.nominal head="What"\n@c syntax.clause form=interrogative verb="is" complement=$wh subject=$n\n@n syntax.nominal head="softwareVersion"\n@r syntax.relation marker="in" from=$c to=$s\n@s syntax.nominal head="Schema.org"'];
        const plan=groundSchemaVocabulary(original,{text:'What is softwareVersion in Schema.org?',syntax});
        assert.equal(plan.intent,schemaVocabularyIntent);
        assert.equal(plan.evidence.originalSemanticGoal,original);
        assert.equal(groundSchemaVocabulary(original,{text:'What is softwareVersion without Schema.org?',syntax}),null);
        for(const provider of [schemaVocabularyTool,'alternate.schema-read']) {
            const definitions=[{...schemaVocabularyTools[0],name:provider}];
            const compiled=installIntentRoles(buildToolCatalog(definitions),routing.replace(schemaVocabularyTool,provider));
            const session=createThinkingSession({definitions,compiled,context:{schemaVocabulary:vocabulary}});
            const response=await session.submitText(plan.requestText);
            assert.equal(response.status,'solved');
            assert.deepEqual(response.result.calls.map(call=>call.tool),[provider]);
            assert.equal(response.observation.value.term.domainIncludes[0].iri,'https://schema.org/SoftwareApplication');
            assert.equal(response.observation.value.term.rangeIncludes[0].iri,'https://schema.org/Text');
            assert.equal(response.observation.evidence[0].release,'30.1');
        }
    } finally {vocabulary.close();}
});

test('all 3,259 independently imported term identities and a stable relation panel match both backends',async()=>{
    const api=await import(pathToFileURL(join(folder,'schema-vocabulary.mjs')));
    const [zip,db,wasmBinary]=await Promise.all(['schema-vocabulary.zip','schema-vocabulary.sqlite','sql-wasm-browser.wasm'].map(file));
    const graph=await api.readSchemaVocabularyZip(zip);
    const node=openNodeSchemaVocabulary(nativeFile);
    const wasm=await api.openBrowserSchemaVocabulary({database:db,wasmBinary});
    const byId=new Map(graph.nodes.map(node=>[node.iri,node.record]));
    const domain=new Map();
    for(const edge of graph.edges) if(edge.predicate==='schema:domainIncludes') {
        const rows=domain.get(edge.target)??new Set();
        rows.add(edge.subject);
        domain.set(edge.target,rows);
    }
    const relationPredicates={subclassOf:'rdfs:subClassOf',subpropertyOf:'rdfs:subPropertyOf',
        domainIncludes:'schema:domainIncludes',rangeIncludes:'schema:rangeIncludes',
        supersededBy:'schema:supersededBy'};
    const list=value=>value===undefined?[]:Array.isArray(value)?value:[value];
    try {
        for(const [iri,record] of byId) {
            const id=record['@id'];
            const native=node.read({term:iri});
            assert.equal(native.status,'ok',id);
            assert.deepEqual(native,wasm.read({term:iri}),id);
            assert.deepEqual(native.term.record,record,id);
            assert.equal(native.term.citation.url,iri);
            assert.equal(native.term.citation.id,id);
            for(const [role,predicate] of Object.entries(relationPredicates)) assert.deepEqual(
                native.term[role].map(edge=>edge.id),list(record[predicate]).map(value=>value['@id']),id+' '+predicate);
        }
        const panel=[...domain.keys()].filter(iri=>list(byId.get(iri)?.['@type']).includes('rdfs:Class'))
            .map(iri=>[sha('schema-domain-parity-v1\t'+iri),iri]).sort(([a],[b])=>a.localeCompare(b)).slice(0,128);
        assert.equal(panel.length,128);
        for(const [,iri] of panel) {
            const input={term:iri,operation:'properties',maxItems:128};
            const native=node.read(input);
            const expected=[...domain.get(iri)].sort();
            assert.deepEqual(native,wasm.read(input),iri);
            assert.equal(native.complete,expected.length<=128,iri);
            assert.deepEqual(native.rows.map(row=>row.iri).sort(),expected.slice(0,128),iri);
            assert.ok(native.rows.every(row=>row.matchedDomain===iri&&row.via.predicate==='schema:domainIncludes'),iri);
        }
        console.log(JSON.stringify({distinctTermParity:byId.size,reverseDomainParity:panel.length}));
    } finally {node.close();wasm.close();}
});
