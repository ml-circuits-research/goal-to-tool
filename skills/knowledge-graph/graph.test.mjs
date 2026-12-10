import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import test from 'node:test';
import {buildGraphDatabase} from './build.mjs';
import {exportGraphSop} from './export.mjs';
import {openGraphStore} from './store.mjs';
import {graphCatalogTools,graphTools,groundGraphCatalogProperty,groundGraphProperty} from './tools.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {declareFocusedCatalog,focusedCatalogTool,namedCatalogTool,readCatalogGoalResult} from '../catalog-read/native-focus.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
const example='@g semantic-goal.query concept="author" possessor=$book\n'+
    '@book semantic-goal.query name="Blue" name="Book"';

test('snapshot import preserves all edges, aliases, exact identities, and usable graph wires',async t=>{
    const folder=await mkdtemp(join(tmpdir(),'graph-fixture-'));
    t.after(()=>rm(folder,{recursive:true,force:true}));
    const graph=join(folder,'source.gz'),archive=join(folder,'alias.tar.gz'),destination=join(folder,'snapshot.sqlite');
    const lines='Q1\tP10\tQ2\r\nQ1\tP10\tQ3\r\nQ1\tP10\tQ2\r\nQ3\tP999\tQ100\r\n';
    const entities='Q1\tBlue Book\tShared Book\tBlue Book\nQ2\tInez\nQ3\tJules\tShared Book\nQ7\n';
    const relations='P10\tauthor\tshared label\nP20\tauthored by\tshared label\n';
    await Promise.all([
        writeFile(graph,gzipSync(lines)),
        writeFile(join(folder,'wikidata5m_entity.txt'),entities),
        writeFile(join(folder,'wikidata5m_relation.txt'),relations)
    ]);
    execFileSync('tar',['-czf',archive,'-C',folder,'wikidata5m_entity.txt','wikidata5m_relation.txt']);
    const expectedGraph=sha(await readFile(graph)),expectedAliases=sha(await readFile(archive));
    const settings={graph,archive,destination,expectedGraph,expectedAliases};
    const built=await buildGraphDatabase(settings);
    assert.deepEqual(built.counts,{triples:4,Q:{rows:4,labels:6},P:{rows:2,labels:4}});
    const graphStore=openGraphStore(destination,{expectedGraph,expectedAliases});
    t.after(()=>graphStore.close());
    await assert.rejects(buildGraphDatabase({...settings,expectedGraph:'invalid'}),/hash/);
    const damaged=join(folder,'damaged.gz');
    const damagedBytes=gzipSync(lines+'Q1\tinvalid\tQ2\n');
    await writeFile(damaged,damagedBytes);
    await assert.rejects(buildGraphDatabase({...settings,graph:damaged,expectedGraph:sha(damagedBytes)}),
        /Invalid graph triple at row 5/);
    const stillValid=openGraphStore(destination,{expectedGraph,expectedAliases});
    assert.equal(stillValid.snapshot.counts.triples,4);
    stillValid.close();
    const cancelled=new AbortController();
    cancelled.abort();
    await assert.rejects(buildGraphDatabase({...settings,signal:cancelled.signal}),{name:'AbortError'});
    assert.equal((await readdir(folder)).some(name=>name.startsWith('.graph-import-')),false);
    const direct=graphStore.lookup({entity:'BLUE BOOK',attribute:'author'});
    assert.equal(direct.status,'ok');
    assert.deepEqual(direct.values.map(row=>row.id),['Q2','Q3']);
    assert.deepEqual(direct.citations.map(row=>row.row),[1,3,2]);
    assert.equal(graphStore.lookup({entity:'Shared Book',attribute:'author'}).status,'ambiguous');
    assert.equal(graphStore.lookup({entity:'Blue Book',attribute:'shared label'}).status,'ambiguous');
    const inverse=graphStore.lookup({entity:'Inez',attribute:'P10',direction:'reverse'});
    assert.deepEqual(inverse.values.map(row=>row.id),['Q1']);
    assert.deepEqual(inverse.citations.map(row=>[row.subject,row.object]),[['Q1','Q2'],['Q1','Q2']]);
    assert.equal(graphStore.lookup({entity:'Blue Book',attribute:'author',limit:1}).complete,false);
    assert.equal(graphStore.lookup({entity:'Jules',attribute:'P999'}).values[0].id,'Q100');
    assert.equal(graphStore.lookup({entity:'Jules',attribute:'author'}).reason,'no-edge-in-snapshot');

    const projected=await exportGraphSop(destination,join(folder,'wires'),{shardSize:2});
    const inventoryText=await readFile(join(projected.path,'inventory.sop'),'utf8');
    const inventory=parseSop(inventoryText).wires;
    let verifySource;
    if(process.env.SOP_GRAPH_UPSTREAM_SCHEMA) {
        const {checkCircuit,checkSchema,loadSchema}=await import(pathToFileURL(process.env.SOP_GRAPH_UPSTREAM_SCHEMA).href);
        const schema=await read('schema.sop');
        assert.deepEqual(checkSchema(schema),[]);
        const standard=loadSchema(schema);
        verifySource=text=>assert.deepEqual(checkCircuit(text,standard),[]);
        verifySource(inventoryText);
    }
    const collected=[];
    for(const shard of inventory.filter(row=>row.type==='graph.shard')) {
        const text=await readFile(join(projected.path,shard.path),'utf8');
        assert.equal(sha(text),shard.digest);
        verifySource?.(text);
        const [provenance,...rows]=parseSop(text).wires;
        assert.equal(provenance.graph,expectedGraph);
        assert.equal(provenance.aliases,expectedAliases);
        assert.ok(rows.every(row=>row.source.$ref==='source'));
        collected.push(...rows);
    }
    assert.equal(projected.wires,20);
    assert.deepEqual(collected.filter(row=>row.type==='graph.edge').map(row=>
        [row.subject,row.predicate,row.object].join('\t')),lines.trim().split('\r\n'));
    assert.deepEqual(collected.filter(row=>row.type==='graph.alias'&&row.owner==='Q1').map(row=>row.text),
        ['Blue Book','Shared Book','Blue Book']);

    const goalText=await read('goal.sop');
    const definitions=graphTools.map(tool=>({...tool,name:'archive.read-relation'}));
    const catalog=buildToolCatalog(definitions);
    const session=createThinkingSession({definitions,compiled:{...catalog,catalogText:catalog.catalogText+goalText},
        context:{graphStore}});
    const plan=groundGraphProperty(example);
    assert.equal(plan.status,'grounded');
    const answer=await session.submitText(plan.requestText);
    assert.equal(answer.status,'solved',answer.cnlText);
    assert.deepEqual(answer.result.calls.map(call=>call.tool),['archive.read-relation']);
    assert.deepEqual(answer.result.facts.filter(row=>row.concept==='wikidata5m-source-edge').map(row=>row.sourceRow),[1,3,2]);
    const scoped=example.replace('possessor=$book','possessor=$book condition="today"');
    assert.equal(groundGraphProperty(scoped).status,'unmatched');
    const broad=groundGraphCatalogProperty(example,{text:'Who is currently the author of Blue Book?'});
    assert.equal(broad.status,'grounded');
    assert.equal(groundGraphCatalogProperty(scoped,{text:'Who is the author of Blue Book?'}),null);
    const optional=[
        namedCatalogTool,focusedCatalogTool,
        ...graphCatalogTools.map(tool=>({...tool,name:'alternate.source-relation'}))
    ].map(semanticTool);
    const required=await read('../catalog-read/native-goals.sop');
    const alternate=createThinkingSession({definitions:optional,
        compiled:declareFocusedCatalog(buildToolCatalog(optional),required),
        context:{graphStore,catalogFacts:{read:async()=>null}}});
    const selected=await alternate.submitText(broad.requestText);
    assert.equal(selected.status,'solved',selected.cnlText);
    assert.deepEqual(selected.result.calls.map(call=>call.tool),['knowledge.read-named-source-field','alternate.source-relation']);
    const receipt=readCatalogGoalResult(selected);
    assert.deepEqual(receipt.value.citations.map(row=>row.row),[1,3,2]);
    assert.equal(new Set(receipt.value.citations.map(row=>row.archiveUrl)).size,1);
    assert.equal(receipt.value.citations[0].predicateUrl,'https://www.wikidata.org/wiki/Property:P10');
});
