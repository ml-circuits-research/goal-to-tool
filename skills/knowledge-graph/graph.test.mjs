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
import {unboxData} from '../../lib/terms.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {declareFocusedCatalog,focusedCatalogTool,namedCatalogTool,namedCatalogRequest,readCatalogGoalResult} from '../catalog-read/native-focus.mjs';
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
    const relations='P10\tauthor\tshared\nP20\tauthored by\tshared\n';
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
    assert.equal(graphStore.lookup({entity:'Blue Book',attribute:'shared'}).status,'ambiguous');
    const inverse=graphStore.lookup({entity:'Inez',attribute:'P10',direction:'reverse'});
    assert.deepEqual(inverse.values.map(row=>row.id),['Q1']);
    assert.deepEqual(inverse.citations.map(row=>[row.subject,row.object]),[['Q1','Q2'],['Q1','Q2']]);
    assert.equal(graphStore.lookup({entity:'Blue Book',attribute:'author',limit:1}).complete,false);
    assert.equal(graphStore.lookup({entity:'Jules',attribute:'P999'}).values[0].id,'Q100');
    assert.equal(graphStore.lookup({entity:'Jules',attribute:'author'}).reason,'no-edge-in-snapshot');
    // A source-declared relation can be read even though it has no edge
    // anywhere in the snapshot. An unlabelled stored predicate also remains usable.
    assert.deepEqual(graphStore.propertyCapabilities(),['P10','P20','P999']);
    assert.equal(graphStore.lookup({entity:'Blue Book',attribute:'P20'}).reason,'no-edge-in-snapshot');
    assert.equal(graphStore.lookup({entity:'Blue Book',attribute:'P777'}).reason,'unresolved-relation');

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
    const unresolved='@g semantic-goal.query concept="shared" possessor=$name\n'+
        '@name semantic-goal.query name="Shared" name="Book"';
    const request=groundGraphCatalogProperty(unresolved,{text:'What is shared for Shared Book?'}).requestText;
    const newSession=(limits)=>createThinkingSession({sessionId:'graph_refinement',definitions:optional,
        compiled:declareFocusedCatalog(buildToolCatalog(optional),required),
        context:{graphStore,catalogFacts:{read:async()=>null}},runOptions:{limits}});
    const first=newSession();
    const subjectQuestion=await first.submitText(request);
    assert.equal(subjectQuestion.question?.kind,'observed-choice',subjectQuestion.cnlText);
    assert.deepEqual(subjectQuestion.question.choices.map(row=>row.id),['Q1','Q3']);
    const invalid=await first.submitText('Q2');
    assert.equal(invalid.question.id,subjectQuestion.question.id);
    assert.equal(invalid.result,undefined);
    const unrelated=await first.submitText('What is the population of France?');
    assert.equal(unrelated.question.id,subjectQuestion.question.id);
    const relationQuestion=await first.submitText('Q1');
    assert.equal(relationQuestion.question?.kind,'observed-choice',relationQuestion.cnlText);
    assert.deepEqual(relationQuestion.question.choices.map(row=>row.id),['P10','P20']);
    assert.equal(relationQuestion.originalRequestText,request);
    const restored=newSession();
    restored.restoreText(first.exportText());
    const resolved=await restored.submitText('P10');
    assert.equal(resolved.status,'solved',resolved.cnlText);
    assert.equal(resolved.originalRequestText,request);
    assert.deepEqual(readCatalogGoalResult(resolved).value.citations.map(row=>row.row),[1,3,2]);
    assert.deepEqual(resolved.result.calls.map(row=>row.tool),['alternate.source-relation']);
    const pin=resolved.result.calls[0].args.input;
    assert.equal(pin.sop,unresolved);
    assert.equal(pin.graphEntity.id,'Q1');
    assert.equal(pin.graphRelation.id,'P10');
    assert.equal(graphStore.lookup({entity:'Shared Book',attribute:'shared'},
        {selection:{graph:expectedGraph,aliases:expectedAliases,entity:'Q2',relation:'P10'}}).status,'not-found');
    assert.equal(graphStore.lookup({entity:'Shared Book',attribute:'shared'},
        {selection:{graph:expectedGraph,aliases:'wrong',entity:'Q1',relation:'P10'}}).reason,'source-snapshot-changed');
    assert.equal((await first.submitText('Cancel')).status,'cancelled');

});

test('a local identity ambiguity lets independent structured providers prove the same scoped property',async()=>{
    const optional=await import('../catalog-read/structured-property.mjs');
    const {readReferenceIntentStop}=await import('../agenda-routing/reference.mjs');
    const [world]=optional.structuredPropertyTools.filter(tool=>tool.name.includes('world'));
    const definitions=[namedCatalogTool,focusedCatalogTool,...graphCatalogTools,
        {...world,name:'registry.replacement',cost:4}].map(semanticTool);
    const original='@q semantic-goal.query concept="substrate" possessor=$owner\n@owner semantic-goal.query name="Cliff" name="fern"';
    const root=groundGraphCatalogProperty(original,{text:'What substrate does Cliff fern grow on?'});
    const citations=['a','b'].map(id=>({id,source:'Independent specimen ledger',url:'https://example.org/ledger#'+id}));
    const owner={id:'independent/fern',name:'Cliff fern',world:'plants',type:'plant'};
    let queried=0;
    const graphStore={lookup:async()=>({status:'ambiguous',entityChoices:[
        {id:'Q10',aliases:['Cliff fern','Cliff fern cultivar']},{id:'Q20',aliases:['Cliff fern','Cliff fern species']}
    ],relationChoices:[]})};
    const context={graphStore,catalogFacts:{read:async()=>null},worldCatalog:{
        find:async entity=>{
            assert.equal(entity,'cliff fern');
            return {status:'ok',complete:true,candidates:[owner],bytes:512};
        },
        lookup:async selector=>{
            queried++;
            assert.deepEqual(selector,{entity:'cliff fern',attribute:'substrate',record:owner.id,type:owner.type,world:owner.world});
            return {status:'ok',complete:true,entity:owner,schemaSlot:'plant.substrate',attribute:'substrate',
                values:citations.map((citation,index)=>({...citation,value:['shale','sandstone'][index]}))};
        },
    }};
    const required=await read('../catalog-read/native-goals.sop');
    const execute=context=>createThinkingSession({definitions,context,
        compiled:declareFocusedCatalog(buildToolCatalog(definitions),required)}).submitText(root.requestText);
    const solved=await execute(context);
    assert.equal(solved.status,'solved',solved.cnlText);
    assert.equal(solved.result.calls.at(-1).tool,'registry.replacement');
    assert.equal(readReferenceIntentStop(solved),null);
    const receipt=readCatalogGoalResult(solved);
    assert.equal(receipt.tool,'registry.replacement');
    const selector=unboxData(solved.result.facts.find(fact=>fact.concept==='verified-source-property').selector);
    assert.equal(selector.schemaSlot,'plant.substrate');
    assert.equal(selector.sourceField,'substrate');
    assert.equal(selector.sourceUrl,citations[0].url);
    assert.deepEqual(receipt.value.citations,citations);
    assert.deepEqual(receipt.value.values.map(row=>row.value),['shale','sandstone']);

    const ambiguous=await execute({...context,worldCatalog:{...context.worldCatalog,
        find:async()=>({status:'ok',complete:true,bytes:512,candidates:[owner,{...owner,id:'different'}]})}});
    assert.notEqual(ambiguous.status,'solved');
    assert.equal(queried,1,'The requested field must not disambiguate the owner.');
    assert.match(readReferenceIntentStop(ambiguous)?.value?.question,/Cliff fern cultivar.*Q10.*Cliff fern species.*Q20/);
    for(const output of [
        {status:'ok',complete:true,entity:{...owner,id:'different'},schemaSlot:'plant.substrate',attribute:'substrate',values:[{...citations[0],value:'shale'}]},
        {status:'partial',complete:false,entity:owner,schemaSlot:'plant.substrate',attribute:'substrate',values:[{...citations[0],value:'shale'}]},
        {status:'ok',complete:true,entity:owner,schemaSlot:'plant.substrate',attribute:'substrate',values:[{id:'undocumented',value:'shale'}]},
    ]) {
        const stopped=await execute({...context,worldCatalog:{...context.worldCatalog,lookup:async()=>output}});
        assert.notEqual(stopped.status,'solved');
        assert.match(readReferenceIntentStop(stopped)?.value?.question,/Cliff fern cultivar/);
    }
    const foreign=namedCatalogRequest({sop:original,text:'',syntax:''},
        {entity:'different subject',attribute:'substrate'});
    const scoped=namedCatalogRequest({sop:original.replace('possessor=$owner','possessor=$owner condition="today"'),text:'',syntax:''},
        {entity:'cliff fern',attribute:'substrate'});
    for(const request of [foreign,scoped]) {
        const stopped=await createThinkingSession({definitions,context,compiled:
            declareFocusedCatalog(buildToolCatalog(definitions),required)}).submitText(request);
        assert.notEqual(stopped.status,'solved');
    }
    assert.equal(queried,1,'Unproven owner or scope did not reach the world store.');
});
