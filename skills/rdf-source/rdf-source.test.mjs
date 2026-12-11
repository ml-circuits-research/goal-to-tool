import assert from 'node:assert/strict';
import test from 'node:test';
import {access,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {zipSync} from 'fflate';
import {serializeCircuit} from '../../lib/sop.mjs';
import {unboxData} from '../../lib/terms.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {importRdf,yagoComponents} from '../../tools/knowledge-import/import-rdf.mjs';
import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';
import {createTypedComparisonStrategy} from '../typed-comparison/index.mjs';
import {openRdfSource} from './store.mjs';
import {createRdfMeasurementTools} from './measurement.mjs';

const checker=process.env.SOP_GRAPH_UPSTREAM_SCHEMA??fileURLToPath(new URL('../../../soplang-nlu/lib/schema.mjs',import.meta.url));
const available=process.env.SOP_GRAPH_UPSTREAM_SCHEMA||await access(checker).then(()=>true,()=>false);
const integration={skip:!available&&'The upstream SOP checker checkout is unavailable'};
const rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const schema='http://schema.org/';
const xsd='http://www.w3.org/2001/XMLSchema#';
const fixture='urn:example:rdf:';
const url=name=>'https://example.test/'+name;
const refs=id=>({$ref:id});
const sourceText=await readFile(new URL('yago-birth.sop',import.meta.url),'utf8');
const semantics=await readFile(new URL('schema.sop',import.meta.url),'utf8');
const stock=createTypedComparisonStrategy({
    catalogText:await readFile(new URL('../typed-comparison/goal.sop',import.meta.url),'utf8'),
    dimensionText:await readFile(new URL('../typed-comparison/dimensions.sop',import.meta.url),'utf8')
});

async function release(directory,output,components,releaseVersion='Fixture 1',options={}){
    const entries=[];
    for(const [name,turtle] of Object.entries(components)){
        const archive=name+'.zip', entry=name+'.ttl';
        const bytes=zipSync({[entry]:Buffer.from(turtle)},{mtime:new Date(2000,0,1)});
        await writeFile(join(directory,archive),bytes);
        entries.push({name,archive,entry,bytes:bytes.length,sha256:contentHash(bytes),origin:url(archive),
            publisher:'Fixture source',release:releaseVersion,license:'CC-BY-4.0'});
    }
    await importRdf({components:entries,input:directory,output,schemaChecker:checker,reserve:0,...options});
    return seal(output,Object.keys(components),releaseVersion);
}
async function seal(output,componentNames,version){
    const entries=[];
    for(const [index,name] of componentNames.entries()){
        const manifest=await readFile(join(output,name,'manifest.sop'));
        entries.push({id:refs('part_'+index),type:'rdf-source.component',name,directory:name,
            manifest_digest:contentHash(manifest)});
    }
    const text=serializeCircuit([{id:refs('release'),type:'rdf-source.release',name:'Fixture rollout',version,coverage:'complete',
        component:entries.map(row=>row.id)},...entries]);
    await writeFile(join(output,'release.sop'),text);
    const {checkCircuit,loadSchema}=await import(pathToFileURL(resolve(checker)).href);
    assert.deepEqual(checkCircuit(text,loadSchema(semantics)),[]);
    return {directory:output,manifestSha256:contentHash(text),requiredComponents:componentNames};
}

const head=`@prefix e: <${fixture}> . @prefix rdf: <${rdf}> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix schema: <${schema}> . @prefix xsd: <${xsd}> .\n`;
const parts={
    facts:head+`e:a rdf:type e:Artist; schema:birthDate "1864-02-29+01:00"^^xsd:date .
e:b rdf:type schema:Person; schema:birthDate "1870"^^xsd:gYear .
e:c rdf:type schema:Person; schema:birthDate "1870-06"^^xsd:gYearMonth .
e:unknown schema:birthDate "1880"^^xsd:gYear .
e:qualified rdf:type schema:Person; schema:birthDate "1880"^^xsd:gYear .
e:two rdf:type schema:Person; schema:birthDate "1830"^^xsd:gYear, "1831"^^xsd:gYear .
e:negative rdf:type schema:Person; schema:birthDate "-0042-03-10"^^xsd:date .
e:a e:completedOn "1892-06"^^xsd:gYearMonth .
e:expired rdf:type schema:Person; schema:birthDate "1872"^^xsd:gYear .
e:sub rdf:type e:Temporary; schema:birthDate "1873"^^xsd:gYear .`,
    labels:head+`e:a rdfs:label "Tavia North"@en, "Tavia North"@mul, "Tavia"@en, "Namesake"@en .
e:b rdfs:label "Oren Hale"@en, "Namesake"@en .
e:c rdfs:label "Neri Stone"@en .
e:quoted rdfs:label "Quoted Only"@en .
e:unknown rdfs:label "Status Unknown"@en .
e:qualified rdfs:label "Qual Name"@en .
e:two rdfs:label "Disputed Year"@en .
e:negative rdfs:label "Ancient Name"@en .
e:expired rdfs:label "Remy Water"@en .
e:sub rdfs:label "Peta Creek"@en .`,
    taxonomy:head+`e:Artist rdfs:subClassOf schema:Person .
e:a rdfs:label "Tavia North"@en .
e:Temporary rdfs:subClassOf schema:Person .`,
    meta:head+`<< e:qualified schema:birthDate "1880"^^xsd:gYear >> e:scope "hypothetical" .
<< e:quoted schema:birthDate "1900"^^xsd:gYear >> e:reference "quoted only" .
<< e:a schema:birthDate "1864-02-29+01:00"^^xsd:date >> e:reference "Registry"@En-US .
<< e:a schema:birthDate "1864-02-29"^^xsd:date >> e:scope "other RDF literal" .
<< e:expired rdf:type schema:Person >> schema:endDate "1892"^^xsd:gYear .
<< e:Temporary rdfs:subClassOf schema:Person >> schema:startDate "1889"^^xsd:gYear .`
};

test('the RDF loader resolves exact names, retains ambiguity and joins annotations only by exact RDF term',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-provider-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const released=await release(directory,join(directory,'pack'),parts);
    const store=openRdfSource(released);
    try{
        const a=store.resolveIdentity('Tavia North',{requiredClass:schema+'Person'});
        assert.equal(a.status,'ok');
        assert.equal(a.identity.iri,fixture+'a');
        assert.equal(a.typeCitations.length,2);
        for(const [name,qualifier] of [['Remy Water','endDate'],['Peta Creek','startDate']]){
            const unresolved=store.resolveIdentity(name,{requiredClass:schema+'Person'});
            assert.equal(unresolved.status,'unverified-type');
            assert.equal(unresolved.typeEvidence.alternatives[0].at(-1).qualifiers[0].predicate,schema+qualifier);
        }
        assert.equal(store.resolveIdentity('Namesake',{requiredClass:schema+'Person'}).status,'ambiguous');
        assert.equal(store.resolveIdentity('Status Unknown',{requiredClass:schema+'Person'}).status,'unverified-type');
        const claim=store.readPredicate(a.identity,schema+'birthDate');
        assert.deepEqual(claim.rows[0].object,['literal','1864-02-29+01:00',xsd+'date','','']);
        assert.deepEqual(claim.rows[0].qualifiers.map(row=>row.object),
            [['literal','Registry',rdf+'langString','en-us','En-US']]);
        const quoted=store.resolveIdentity('Quoted Only');
        assert.equal(store.readPredicate(quoted.identity,schema+'birthDate').status,'not-found');
        assert.equal(store.readPredicate({...a.identity,manifestSha256:'0'.repeat(64)},schema+'birthDate').status,'invalid');
    }finally{store.close();}
    assert.throws(()=>openRdfSource({...released,manifestSha256:'0'.repeat(64)}),/checksum/u);
    assert.throws(()=>openRdfSource({...released,requiredComponents:['facts','schema']}),/incomplete/u);
});

test('an independently named provider can replace the existing comparison sources',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-provider-native-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const store=openRdfSource(await release(directory,join(directory,'pack'),parts));
    t.after(()=>store.close());
    const profile=sourceText.replace('knowledge.read-yago-civil-birth-year','archive.provider')
        .trimEnd()+' neutral="'+fixture+'reference"\n';
    const provider=createRdfMeasurementTools(profile);
    const definitions=[...provider,...stock.tools.filter(tool=>tool.kind==='pure')];
    const compiled=buildToolCatalog(definitions);
    const create=()=>createThinkingSession({definitions,compiled:{...compiled,catalogText:compiled.catalogText+stock.catalogText},
        context:{rdfSource:store}});
    const question=(left,right)=>'@q semantic-goal.query concept="old" more="old" tense=present polarity=asked theme=$a standard=$b\n'+
       '@a semantic-goal.query '+left.split(' ').map(word=>'name="'+word+'"').join(' ')+'\n'+
       '@b semantic-goal.query '+right.split(' ').map(word=>'name="'+word+'"').join(' ');
    const session=create();
    const plan=stock.project(question('Tavia North','Oren Hale'));
    const resolved=await session.submitText(plan.requestText);
    assert.equal(resolved.status,'solved');
    const view=stock.present(resolved,{catalog:session.registered.catalog});
    assert.equal(view.observation.value.answer.holds,true);
    assert.equal(view.observation.value.answer.first.sourceRecord.assertions[0].qualifiers.length,1);
    assert.equal(view.observation.value.citations[0].literal.lexical,'1864-02-29+01:00');
    assert.equal(view.observation.value.citations[0].recordId,fixture+'a');
    assert.equal(resolved.result.calls.filter(call=>call.tool==='archive.provider').length,2);
    for(const rest of ['Neri Stone','Qual Name','Ancient Name','Namesake','Disputed Year','Remy Water','Peta Creek']){
        const next=create();
        const response=await next.submitText(stock.project(question('Oren Hale',rest)).requestText);
        assert.equal(response.status,'blocked',rest);
        const answer=stock.present(response,{catalog:next.registered.catalog});
        assert.equal(answer.openGoal,true,rest);
        assert.equal(answer.observation,undefined);
    }
});

test('the same civil-year provider projects a separately declared completion date',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-provider-completion-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const store=openRdfSource(await release(directory,join(directory,'pack'),parts));
    t.after(()=>store.close());
    const profile=sourceText.replace('knowledge.read-yago-civil-birth-year','archive.completion')
        .replace('birth-order','completion-order').replace('birth-year','completion-year')
        .replace(schema+'birthDate',fixture+'completedOn');
    assert.throws(()=>createRdfMeasurementTools(profile.replace('unit="year"','unit="cm"')),/Invalid RDF measurement/u);
    const definitions=createRdfMeasurementTools(profile);
    const compiled=buildToolCatalog(definitions);
    const catalogText=compiled.catalogText+
        '@completion goal.intent concept="answer.completion-year"\n'+
        '@measurement kb.pattern concept="source-measurement" selector=?topic dimension="completion-order"\n'+
        '@wanted goal.want intent=$completion pattern=$measurement order=1\n';
    const session=createThinkingSession({definitions,compiled:{...compiled,catalogText},context:{rdfSource:store}});
    const answer=await session.submitText('@q semantic-goal.task concept="answer.completion-year" agent=assistant topic="Tavia"\n');
    assert.equal(answer.status,'solved',answer.result?.detail);
    const row=answer.result.facts.find(fact=>fact.concept==='source-measurement');
    const operand=unboxData(row.operand);
    assert.equal(operand.reported,'1892 CE');
    assert.equal(operand.citation.literal.lexical,'1892-06');
    assert.equal(operand.citation.sourceField,fixture+'completedOn');
});

test('the complete YAGO schema exposes real predicate documentation and SHACL constraints without claiming its facts', {
    skip:!available||!process.env.SOP_YAGO_INTAKE
},async t=>{
    const input=process.env.SOP_YAGO_INTAKE;
    const directory=await mkdtemp(join(tmpdir(),'rdf-provider-yago-schema-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const intake=JSON.parse(await readFile(join(input,'intake.json'),'utf8'));
    const components=yagoComponents(intake).filter(row=>row.name==='schema');
    const output=join(directory,'pack');
    const [report]=await importRdf({components,input,output,schemaChecker:checker,reserve:0,indexMode:'online'});
    assert.equal(report.coverage,'complete');
    assert.equal(report.quads,5536);
    const source=openRdfSource(await seal(output,['schema'],components[0].release));
    try{
        const resolved=source.resolveIdentity('Birth Date');
        assert.equal(resolved.status,'ambiguous');
        assert.ok(resolved.candidates.some(row=>row.iri==='http://yago-knowledge.org/schema#birthDate_property'));
        const property=resolved.candidates.find(row=>row.iri===schema+'birthDate');
        assert.ok(property);
        const comment=source.readPredicate(property,'http://www.w3.org/2000/01/rdf-schema#comment');
        assert.equal(comment.status,'ok');
        assert.equal(comment.rows[0].object[1],'The date of birth of a Person');
        assert.equal(comment.rows[0].citation.entry,'yago-schema.ttl');
        const classGate=source.resolveIdentity('Person',{requiredClass:schema+'Person'});
        assert.notEqual(classGate.status,'ok');
    }finally{source.close();}
});

test('global alias fan-out and incomplete published components stay unresolved',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-provider-fanout-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const many=Array.from({length:44},(_,index)=>'e:s'+index+' rdfs:label "Shared Label"@en .').join('\n');
    const full=await release(directory,join(directory,'full'),{labels:head+many});
    const source=openRdfSource(full);
    try{
        const match=source.resolveIdentity('Shared Label');
        assert.equal(match.status,'ambiguous');
        assert.equal(match.truncated,true);
        assert.equal(match.candidates.length,32);
        assert.equal(new Set(match.candidates.map(row=>row.iri)).size,32);
    }finally{source.close();}
    const prefix=await release(directory,join(directory,'prefix'),{labels:head+many},'Fixture 1',{limit:10});
    assert.throws(()=>openRdfSource(prefix),/not a complete/u);
});
