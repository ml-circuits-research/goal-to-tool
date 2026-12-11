import assert from 'node:assert/strict';
import test from 'node:test';
import {access,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {zipSync} from 'fflate';
import {serializeCircuit} from '../../lib/sop.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {makeSemanticToolObservation,parseObservation} from '../../lib/observations.mjs';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
import {createRdfCompositionalTools} from './compositional.mjs';
import {createRdfCompositionalPresenter} from './compositional-presentation.mjs';
import {createRdfHypothesisBackend} from './hypotheses.mjs';
import {createRelationHypothesisStrategy} from '../property-hypotheses/strategy.mjs';
import {bindObservedChoice} from '../../lib/observed-clarification.mjs';
import {unboxData} from '../../lib/terms.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {importRdf,yagoComponents} from '../../tools/knowledge-import/import-rdf.mjs';
import {contentHash} from '../../tools/knowledge-import/rdf-wires.mjs';
import {createCompositionalStrategy} from '../compositional-query/strategy.mjs';
import {createTypedComparisonStrategy} from '../typed-comparison/index.mjs';
import {openRdfSource} from './store.mjs';
import {openRdfObligationSource} from './typed-obligations.mjs';
import {compileTypedObligationCatalog,createTypedObligationStrategy} from '../typed-obligations/index.mjs';
import {createRdfPropertySource} from './property.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {namedCatalogRequest,projectNamedProperty,readCatalogGoalResult} from '../catalog-read/native-focus.mjs';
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
e:a e:completedOn "1892-06"^^xsd:gYearMonth; e:surface "0.070"^^xsd:decimal;
    schema:deathDate "1945-07-19"^^xsd:date .
e:b e:surface "0.090"^^xsd:decimal, "0.096"^^xsd:decimal .
e:expired rdf:type schema:Person; schema:birthDate "1872"^^xsd:gYear .
e:sub rdf:type e:Temporary; schema:birthDate "1873"^^xsd:gYear .`,
    labels:head+`e:a rdfs:label "Tavia North"@en, "Tavia North"@mul, "Tavia"@en, "Namesake"@en .
e:b rdfs:label "Oren Hale"@en, "Oren"@en, "Namesake"@en .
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
e:Temporary rdfs:subClassOf schema:Person .
e:surface rdfs:label "Gloss"@en .
e:surfaceShape rdfs:label "Gloss"@en; <http://www.w3.org/ns/shacl#path> e:surface .
e:otherShape rdfs:label "Pigment"@en; <http://www.w3.org/ns/shacl#path> e:other .
e:againShape rdfs:label "Pigment"@en; <http://www.w3.org/ns/shacl#path> e:surface .
schema:Person rdfs:label "Person"@en .
e:deathShape rdfs:label "Death Date"@en; <http://www.w3.org/ns/shacl#path> schema:deathDate .`,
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

const propertyProfile=name=>`@rdf rdf-source.property name="${name}" version="Fixture 1" component="facts" component="labels" component="taxonomy" component="meta" ontology="taxonomy" language="en" path="http://www.w3.org/ns/shacl#path" property_type="${rdf}Property"\n`;
const nativeGoal=await readFile(new URL('../catalog-read/native-goals.sop',import.meta.url),'utf8');
const propertyQuestion=(attribute,name)=>'@q semantic-goal.query concept="'+attribute+'" possessor="'+name+'"\n';

test('RDF aliases prove a property path, preserve lexical values and retain unresolved cardinality',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-property-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const complete=await release(directory,join(directory,'complete'),parts);
    const {meta,...withoutMetadata}=parts;
    const missing=await release(directory,join(directory,'incomplete'),withoutMetadata);
    const create=(descriptor,name)=>{
        const provider=createRdfPropertySource(propertyProfile(name),descriptor);
        t.after(()=>provider.close());
        const built=buildToolCatalog(provider.tools);
        const catalogText=built.catalogText+nativeGoal.split('\n').filter(line=>
            line.startsWith('@source_focus_named_')&&!line.startsWith('@source_focus_named_summary')).join('\n')+'\n';
        const session=createThinkingSession({definitions:provider.tools,compiled:{...built,catalogText}});
        const plan=(attribute,owner)=>projectNamedProperty(propertyQuestion(attribute,owner),{text:'Read the field.',syntax:[]});
        return {provider,session,plan};
    };
    const a=create(complete,'example.rdf-blue');
    const ready=await a.session.submitText(a.plan('gloss','Tavia').requestText);
    assert.equal(ready.status,'solved',ready.result.detail);
    const fact=ready.result.facts.find(row=>row.concept==='verified-source-property');
    assert.deepEqual(unboxData(fact.typedValues)[0].term,['literal','0.070',xsd+'decimal','','']);
    assert.equal(readCatalogGoalResult(ready).value.fieldEvidence.length,2);
    const unknown=await a.session.submitText(a.plan('pigment','Tavia').requestText);
    assert.equal(unknown.status,'needs_input');
    const candidates=unknown.result.facts.find(row=>row.concept==='rdf-property-candidates');
    assert.deepEqual(unboxData(candidates.candidates).map(row=>row.iri),[fixture+'other',fixture+'surface']);
    assert.ok(unboxData(candidates.candidates).every(row=>row.attestedLabel[1]==='Pigment'&&row.citations.length===2));
    await a.session.submitText('Cancel');
    const ambiguity=unknown.result.facts.find(row=>row.concept==='observed-input-ambiguity');
    const offered=unboxData(ambiguity.options)[1].value;
    const original=a.plan('pigment','Tavia').requestText;
    for(const selection of [{...offered,manifestSha256:'0'.repeat(64)},
        {...offered,iri:fixture+'unoffered'},{...offered,requested:'gloss'}]){
        const refused=await a.session.submitText(bindObservedChoice(original,'rdfPredicate',selection));
        assert.equal(refused.status,'blocked');
        assert.equal(refused.result.facts.some(row=>row.concept==='verified-source-property'&&row.field==='pigment'),false);
    }
    assert.equal(unknown.result.facts.some(row=>row.concept==='verified-source-property'&&row.field==='pigment'),false);
    const partial=await a.session.submitText(a.plan('gloss','Oren').requestText);
    assert.equal(partial.status,'blocked');
    const view=a.provider.present(partial,{catalog:a.session.registered.catalog});
    assert.equal(view?.openGoal,true,JSON.stringify({calls:partial.result.calls,trace:partial.result.traceText}));
    assert.match(view.presentation,/0.090.*0.096/u);
    assert.equal(view.citations.length,2);
    const partialFact=partial.result.facts.find(row=>row.concept==='sourced-rdf-values'&&row.entity==='oren');
    assert.equal(partialFact.enumerationComplete,true);
    assert.deepEqual(unboxData(partialFact.typedValues).map(row=>row.term[1]),['0.090','0.096']);
    assert.equal(partial.result.facts.some(row=>row.concept==='verified-source-property'&&row.entity==='oren'),false);
    const rejects=[
        changed=>{changed.status='cancelled';changed.result.status='cancelled';},
        changed=>{changed.status='policy_blocked';changed.result.status='policy_blocked';},
        changed=>{changed.result.calls[0].args.field='pigment';},
        changed=>{changed.result.calls[0].args.entity='tavia';},
        changed=>{changed.result.observations[0].operation+='-foreign';},
        changed=>{changed.result.history=changed.result.history.filter(row=>row.fact.concept!=='sourced-rdf-values');},
        changed=>{changed.result.observations[0].text=changed.result.observations[0].text
            .replace('https://example.test/facts.zip','https://example.test/forged.zip');}
    ];
    for(const tamper of rejects){
        const changed=structuredClone(partial);
        tamper(changed);
        assert.equal(a.provider.present(changed,{catalog:a.session.registered.catalog}),null);
    }
    const bad=create(missing,'example.rdf-incomplete');
    const rejected=await bad.session.submitText(bad.plan('gloss','Tavia').requestText);
    assert.notEqual(rejected.status,'solved');
});

test('a distinct pure tool binds the exact RDF lexical value as a native prerequisite',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-property-consumer-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    for(const [name,lexical] of [['blue','0.070'],['green','0.080'],['empty',undefined]]){
        const dataset={...parts,facts:lexical?parts.facts.replace('0.070',lexical):parts.facts.replace('; e:surface "0.070"^^xsd:decimal','')};
        const descriptor=await release(directory,join(directory,name),dataset);
        const provider=createRdfPropertySource(propertyProfile('example.rdf-'+name),descriptor);
        t.after(()=>provider.close());
        const consumer=semanticTool({
            name:'example.copy-lexical',kind:'pure',family:'knowledge',description:'Extract the exact lexical text of one typed literal.',
            inputFields:[],nativeParameters:true,parameterOnly:true,
            parameters:[field('target','Record'),field('entity','string'),field('field','string'),field('values','Records')],
            outputs:[field('lexical','string')],
            parameterNeeds:[{concept:'verified-source-property',parameters:{input:'target',entity:'entity',field:'field',typedValues:'values'}}],
            observedFacts:[{concept:'exact-lexical',fields:{target:'Record',entity:'string',field:'string',lexical:'string'},
                required:true,parameters:{target:'target',entity:'entity',field:'field'},outputs:{lexical:'lexical'}}],
            run({target,entity,field:requested,values}){
                const lexical=values[0].term[1];
                return result({lexical},lexical,{epistemic:'entailed',
                    facts:[{concept:'exact-lexical',target,entity,field:requested,lexical}]});
            }
        });
        const definitions=[consumer,...provider.tools], built=buildToolCatalog(definitions);
        const catalogText=built.catalogText+'@c goal.intent concept="answer.lexical"\n'+
            '@value kb.pattern concept="exact-lexical" target=?theme entity=?topic field=?property\n'+
            '@need goal.want intent=$c pattern=$value order=1\n';
        const session=createThinkingSession({definitions,compiled:{...built,catalogText}});
        const sop=propertyQuestion('gloss','Tavia');
        const request=namedCatalogRequest({sop,text:'Same field.',syntax:''},{entity:'tavia',attribute:'gloss'})
            .replace('answer.named-source-field','answer.lexical');
        const answer=await session.submitText(request);
        assert.equal(answer.status,lexical?'solved':'blocked',JSON.stringify({detail:answer.result.detail,calls:answer.result.calls,trace:answer.result.traceText}));
        assert.equal(answer.result.facts.find(row=>row.concept==='exact-lexical')?.lexical,lexical);
        assert.equal(answer.result.calls.some(call=>call.tool===consumer.name),Boolean(lexical));
    }
});


test('RDF semantic property goals are source-substitutable and cannot discharge missing scope or a mismatched field',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'semantic-property-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    for(const [label,date] of [['east','1945-07-19'],['west','1948-09-02'],['absent',undefined]]){
        const facts=date?parts.facts.replace('1945-07-19',date):parts.facts.replace(';\n    schema:deathDate "1945-07-19"^^xsd:date','');
        const installed=await release(directory,join(directory,label),{...parts,facts});
        const provider=createRdfPropertySource(propertyProfile('semantic.'+label),installed);
        t.after(()=>provider.close());
        const compiled=buildToolCatalog(provider.tools);
        const catalogText=compiled.catalogText+nativeGoal.split('\n').filter(line=>
            line.startsWith('@semantic_property_')&&!line.startsWith('@semantic_property_query')).join('\n')+'\n';
        const session=createThinkingSession({definitions:provider.tools,compiled:{...compiled,catalogText}});
        const query='@q semantic-goal.query concept="die" tense=past agent=$name time=asked\n'+
            '@name semantic-goal.query concept="person" name="Tavia" name="North"\n';
        const plan=projectNamedProperty(query,{text:'Read the asked event time.'});
        const result=await session.submitText(plan.requestText);
        assert.equal(result.status,date?'solved':'blocked',result.cnlText);
        const receipt=readCatalogGoalResult(result);
        assert.equal(receipt?.value.values[0].term[1],date);
        if(!date)continue;
        assert.equal(receipt.value.scope.proofs[0].type,schema+'Person');
        assert.equal(receipt.value.scope.proofs[0].citations.length,3);
        assert.ok(result.result.facts.some(row=>row.concept==='verified-semantic-property'));
        assert.ok(!result.result.facts.some(row=>row.concept==='verified-source-property'));
        const pending=query.replace('name="North"','name="North" gender=female');
        const extra=await session.submitText(projectNamedProperty(pending,{text:'Check the requested event scope.'}).requestText);
        assert.equal(extra.status,'blocked');
        assert.match(provider.present(extra,{catalog:session.registered.catalog}).presentation,/gender scope was unverified/u);
        assert.deepEqual(unboxData(extra.result.facts.find(row=>row.concept==='sourced-rdf-values'&&
            unboxData(row.input).sop===pending).scope).pending,[{role:'gender',value:'female'}]);
        const unproven=await session.submitText(namedCatalogRequest({sop:query,text:'Changed field.',syntax:''},
            {entity:'tavia north',attribute:'height'},plan.intent));
        assert.equal(unproven.status,'blocked');
    }
});

test('scoped RDF joins a declared external identity in the unchanged property goal',integration,async t=>{
    const dir=await mkdtemp(join(tmpdir(),'rdf-linked-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const directory=join(dir,'pack');
    const longSubject='urn:fixture:long-anchor:'+('measured-record-'.repeat(17));
    await release(dir,directory,{
        facts:head+`<${longSubject}> <urn:fixture:corresponds> <urn:fixture:id:X49>; e:estimate "0.800"^^xsd:decimal .
e:a <urn:fixture:corresponds> <urn:fixture:id:X41>; e:weight "0.070"^^xsd:decimal; e:length 8; e:date "1822-02-03"^^xsd:date; rdf:type e:Sculpture; rdfs:comment "excerpt" .
e:b <urn:fixture:corresponds> <urn:fixture:id:X42>; e:weight "0.125"^^xsd:decimal .
e:c <urn:fixture:corresponds> <urn:fixture:id:X43>; e:weight "0.200"^^xsd:decimal .
e:d <urn:fixture:corresponds> <urn:fixture:id:X43>; e:weight "0.300"^^xsd:decimal .
e:a <urn:fixture:corresponds> <urn:fixture:id:X41>; e:curator e:lead; e:authored e:leaf, e:square .
e:lead e:weight "0.900"^^xsd:decimal; e:date "1822-02-03+01:00"^^xsd:date; e:width 8, 9; e:caption "recorded"@en, "enregistré"@fr; rdfs:comment "preliminary note"; e:overflow
    ${Array.from({length:33},(_,index)=>'e:member'+index).join(', ')} .
e:e <urn:fixture:corresponds> <urn:fixture:id:X47>; e:curator e:alternate; e:estimate "0.501"^^xsd:decimal .
e:a e:estimate "0.070"^^xsd:decimal, "matte"@En; e:mentor e:lead .
e:lead <urn:fixture:corresponds> <urn:fixture:id:X50> .
e:a e:bounded ${Array.from({length:9},(_,index)=>'"item-'+index+'"').join(', ')} .
e:leaf <urn:fixture:corresponds> <urn:fixture:id:X48> .
e:alternate e:weight "0.300"^^xsd:decimal .
e:qualifiedOwner e:weight "0.960"^^xsd:decimal .
e:b e:curator e:qualifiedOwner .
e:a e:assistant e:lead, e:alternate .
e:c <urn:fixture:corresponds> <urn:wrong:id:X45> .
e:c <urn:fixture:corresponds> <urn:fixture:id:X46> .`,
        meta:head+`<< e:b e:weight "0.125"^^xsd:decimal >> e:restriction "estimated" .
<< e:c <urn:fixture:corresponds> <urn:fixture:id:X46> >> e:restriction "tentative" .
<< e:a e:estimate "0.070"^^xsd:decimal >> e:restriction "estimated" .
<< e:a e:quotedOnly "not asserted" >> e:restriction "reported" .
<< e:lead e:quotedOnly "unasserted terminal" >> e:restriction "reported" .
<< e:qualifiedOwner e:weight "0.960"^^xsd:decimal >> e:restriction "estimated" .`,
        taxonomy:head+`e:f rdfs:label "Weight"@en; <http://www.w3.org/ns/shacl#path> e:weight .
e:g rdfs:label "Length"@en; <http://www.w3.org/ns/shacl#path> e:length .
e:h rdfs:label "Inscription"@en; <http://www.w3.org/ns/shacl#path> e:date .
e:i rdfs:label "Classification"@en; <http://www.w3.org/ns/shacl#path> rdf:type .
e:j rdfs:label "Description"@en; <http://www.w3.org/ns/shacl#path> rdfs:comment .
e:k rdfs:label "Curator"@en; <http://www.w3.org/ns/shacl#path> e:curator .
e:l rdfs:label "Assistant"@en; <http://www.w3.org/ns/shacl#path> e:assistant .
e:m rdfs:label "Width"@en; <http://www.w3.org/ns/shacl#path> e:width .
e:n rdfs:label "Overflow"@en; <http://www.w3.org/ns/shacl#path> e:overflow .
e:estimate rdfs:label "recorded measurement"@en .
e:mentor rdfs:label "recorded guidance"@en .
e:o rdfs:label "Attributed"@en; <http://www.w3.org/ns/shacl#path> e:quotedOnly .`
    });
    const census=JSON.stringify({component:'labels',archiveSha256:'a'.repeat(64),entrySha256:'b'.repeat(64),
        quads:1,quotedTermOccurrences:0,predicates:{'http://www.w3.org/2000/01/rdf-schema#comment':1}});
    await writeFile(join(directory,'omitted.json'),census);
    const complete=await readFile(join(directory,'release.sop'),'utf8');
    const scoped=complete.replace('coverage="complete"','coverage="positive-subset" omission=$omit')+
        '@omit rdf-source.omission name="labels" census="omitted.json" census_digest="'+contentHash(census)+'"\n';
    await writeFile(join(directory,'positive-scope.sop'),scoped);
    const bridge='@bridge rdf-source.identity-bridge name="test.link-external-id" source="synthetic" namespace="urn:fixture:id:" id_prefix="X" predicate="urn:fixture:corresponds"\n';
    const {loadSchema,checkCircuit}=await import(pathToFileURL(resolve(checker)).href);
    assert.deepEqual(checkCircuit(scoped,loadSchema(semantics)),[]);
    assert.deepEqual(checkCircuit(bridge,loadSchema(semantics)),[]);
    const profile=propertyProfile('test.scoped-property').replace('component="labels" ','').trimEnd()+
        ' field=$caption\n@caption rdf-source.field alias="caption" predicate="urn:example:rdf:caption" language="en"\n';
    const provider=createRdfPropertySource(profile,{directory,manifestSha256:contentHash(scoped),identityBridgeText:bridge});
    t.after(()=>provider.close());
    const external=(name,id)=>semanticTool({
        name,kind:'read',family:'knowledge',cost:1,nativeParameters:true,parameterOnly:true,inputFields:[],
        description:'Independently attest a synthetic identity.',
        parameters:[field('name','string')],outputs:[field('identity','Record')],
        observedFacts:[{concept:'public-source-entity',fields:{name:'string',source:'string',identity:'Record'},
            parameters:{name:'name'},constants:{source:'synthetic'},outputs:{identity:'identity'}}],
        run({name:selector}){
            const identity={source:'synthetic',id,graph:'c'.repeat(64),aliases:'d'.repeat(64)};
            return result({identity},'Synthetic attestation.',{epistemic:'observed',
                facts:[{concept:'public-source-entity',name:selector,source:'synthetic',identity}]});
        }
    });
    const ask=async (field,id,alias='test.external-identity',installed=provider)=>{
        const tools=[external(alias,id),...installed.tools];
        const built=buildToolCatalog(tools);
        const catalogText=built.catalogText+nativeGoal.split('\n').filter(line=>
            line.startsWith('@source_focus_named_')&&!line.startsWith('@source_focus_named_summary')).join('\n')+'\n';
        const session=createThinkingSession({definitions:tools,compiled:{...built,catalogText}});
        const plan=projectNamedProperty(propertyQuestion(field,'Tavia'),{text:'Read the field.',syntax:[]});
        return session.submitText(plan.requestText);
    };
    const full=createRdfPropertySource(profile,{directory,coverage:'complete',
        manifestSha256:contentHash(complete),identityBridgeText:bridge});
    t.after(()=>full.close());
    assert.deepEqual(full.open().scopeEvidence,{coverage:'complete',manifestSha256:contentHash(complete),
        included:['facts','meta','taxonomy'],omitted:[]});
    assert.equal(provider.open().scopeEvidence.coverage,'positive-subset');
    const fullAnswer=await ask('description','X41','test.substitute-full-identity',full);
    assert.equal(fullAnswer.status,'solved');
    const linked=unboxData(fullAnswer.result.facts.find(row=>row.concept==='linked-source-identity').identity);
    assert.deepEqual(linked.links.scope,full.open().scopeEvidence);
    assert.equal((await ask('weight','X42','test.full-qualified-identity',full)).status,'blocked');
    assert.equal((await ask('weight','X43','test.full-ambiguous-identity',full)).status,'blocked');
    const fullMismatch=createRdfPropertySource(profile,{directory,coverage:'complete',
        manifestSha256:contentHash(scoped),identityBridgeText:bridge});
    const subsetMismatch=createRdfPropertySource(profile,{directory,coverage:'positive-subset',
        manifestSha256:contentHash(complete),identityBridgeText:bridge});
    assert.throws(()=>fullMismatch.open(),/manifest checksum mismatch/u);
    assert.throws(()=>subsetMismatch.open(),/manifest checksum mismatch/u);
    assert.throws(()=>createRdfPropertySource(profile,{directory,coverage:'positive-subset',
        manifestSha256:contentHash(scoped)}),/requires an exact identity bridge/u);
    assert.throws(()=>createRdfPropertySource(profile,{directory,coverage:'complete',
        manifestSha256:contentHash(complete),identityBridgeText:bridge.replace('id_prefix="X"','id_prefix="XX"')}),
    /Invalid RDF identity bridge/u);
    for(const [field,term] of [
        ['weight',['literal','0.070',xsd+'decimal','','']],
        ['length',['literal','8',xsd+'integer','','']],
        ['inscription',['literal','1822-02-03',xsd+'date','','']],
        ['classification',['iri',fixture+'Sculpture']]
    ]){
        const response=await ask(field,'X41','test.substitute-external');
        assert.equal(response.status,'solved',JSON.stringify(response.result.calls));
        assert.deepEqual(response.result.calls.map(call=>call.tool),
            ['test.substitute-external','test.link-external-id','test.scoped-property']);
        const proof=response.result.facts.find(row=>row.concept==='verified-source-property');
        assert.deepEqual(unboxData(proof.typedValues)[0].term,term);
        const identity=unboxData(response.result.facts.find(row=>row.concept==='linked-source-identity').identity);
        assert.equal(identity.links.rows.length,2);
    }
    for(const [field,id,expected] of [['weight','X42','sourced-rdf-values'],['description','X41','sourced-rdf-values'],
        ['weight','X43','source-identity-links'],['weight','X44','source-identity-links'],
        ['weight','X45','source-identity-links'],['weight','X46','source-identity-links']]){
        const response=await ask(field,id);
        assert.notEqual(response.status,'solved');
        assert.ok(response.result.facts.some(row=>row.concept===expected),JSON.stringify(response.result.calls));
        assert.equal(response.result.facts.some(row=>row.concept==='verified-source-property'),false);
        if(expected==='source-identity-links'){
            assert.equal(response.result.calls.some(call=>call.tool==='test.scoped-property'),false);
            const [witness]=response.result.facts.filter(row=>row.concept===expected);
            const links=unboxData(witness.links);
            assert.equal(links.rows.length,({X43:2,X46:1})[id]??0);
            if(id==='X46')assert.equal(links.rows[0].qualifiers[0].object[1],'tentative');
        }
    }
    const [rolesText,identityText,composedText,cardinalityText]=await Promise.all(
        ['roles.sop','identity-goals.sop','native-goals.sop','cardinality-goals.sop'].map(name=>
            readFile(new URL('../compositional-query/'+name,import.meta.url),'utf8')));
    const framesText='@recorded rdf-source.composition-frame relation="write" predicate="urn:example:rdf:authored" '+
        'anchor_role="agent" answer_role="theme" direction="forward" provenance="https://example.test/recording-policy"';
    assert.deepEqual(checkCircuit(framesText,loadSchema(semantics)),[]);
    const configuration={...provider,rolesText,framesText,manifest:contentHash(scoped)};
    const presentPartial=createRdfCompositionalPresenter(configuration);
    const strategy=createCompositionalStrategy({rolesText,identityText,nativeText:composedText,cardinalityText,presentPartial});
    const composed=createRdfCompositionalTools(configuration);
    const buildComposed=({seed=external('test.proven-catalog','X41'),reverse=false,rename=false}={})=>{
        const adapters=rename?composed.map((tool,index)=>({...tool,name:'alternate.rdf-'+index})):composed;
        const tools=[seed,...provider.tools,...adapters,...strategy.tools];
        const definitions=reverse?tools.reverse():tools;
        const built=buildToolCatalog(definitions);
        const catalogText=[built.catalogText,identityText,composedText,cardinalityText].join('\n');
        return createThinkingSession({definitions,compiled:{...built,catalogText}});
    };
    const chained=(last='weight',middle='curator',scope='')=>'@q semantic-goal.query concept="'+last+'" possessor=$middle'+scope+
        '\n@middle semantic-goal.query concept="'+middle+'" possessor=$owner\n@owner semantic-goal.query name="Nola"';
    function composeRequest(session,sop){
        const plan=strategy.project(sop,{catalog:session.registered.catalog});
        assert.ok(plan?.requestText,sop);
        return plan.requestText;
    }
    const session=buildComposed();
    const fixed=composeRequest(session,chained());
    const solved=await session.submit({requestText:fixed});
    assert.equal(solved.status,'solved',JSON.stringify(solved.result.calls));
    const terminal=solved.result.facts.find(row=>row.concept==='verified-composed-property');
    assert.equal(unboxData(terminal.answer).values[0].term[1],'0.900');
    assert.equal(solved.result.facts.filter(row=>row.concept==='composed-relation-identity').length,1);
    const date=await session.submit({requestText:composeRequest(session,chained('inscription'))});
    assert.equal(date.status,'solved');
    assert.deepEqual(unboxData(date.result.facts.find(row=>row.concept==='verified-composed-property').answer).values[0].term,
        ['literal','1822-02-03+01:00',xsd+'date','','']);
    const caption=await session.submit({requestText:composeRequest(session,chained('caption'))});
    assert.equal(caption.status,'solved');
    assert.deepEqual(unboxData(caption.result.facts.find(row=>row.concept==='verified-composed-property').answer).values
        .map(row=>row.term.slice(1,4)),[['recorded','http://www.w3.org/1999/02/22-rdf-syntax-ns#langString','en']]);
    const substituted=buildComposed({reverse:true,rename:true,seed:external('test.other-catalog','X42')});
    const qualified=await substituted.submit({requestText:fixed});
    assert.notEqual(qualified.status,'solved');
    assert.ok(qualified.result.facts.some(row=>row.concept==='observed-composed-rdf-values'&&
        unboxData(row.values).rows.some(record=>record.term[1]==='0.960'&&record.qualifiers.length)));
    const alternatePresenter=createRdfCompositionalPresenter(configuration);
    const registered=createCompositionalStrategy({rolesText,identityText,nativeText:composedText,cardinalityText,
        presentPartial:alternatePresenter});
    const ctx={catalog:substituted.registered.catalog};
    const visible=registered.present(qualified,ctx);
    assert.match(visible?.presentation??'',/0\.960.*qualified|0\.960.*qualifications/u);
    assert.ok(visible.citations.some(row=>row.sourceField===fixture+'weight'));
    assert.ok(visible.citations.some(row=>row.sourceField===fixture+'restriction'));
    const terminalCall=qualified.result.calls.find(call=>call.tool==='alternate.rdf-4');
    assert.ok(terminalCall);
    const mutations=[
        draft=>{draft.effectiveRequestText=composeRequest(substituted,chained('weight','curator',' time="1822"'));},
        draft=>{draft.result.observations=draft.result.observations.filter(row=>row.operation!==terminalCall.operation);},
        draft=>{draft.result.history=draft.result.history.filter(row=>row.fact.concept!=='observed-composed-rdf-values');},
        draft=>{draft.result.observations.find(row=>row.operation===terminalCall.operation).text=
            draft.result.observations.find(row=>row.operation===terminalCall.operation).text.replaceAll('0.960','0.111');},
        draft=>{draft.result.calls.find(row=>row.operation===terminalCall.operation).args.owner.manifestSha256='0'.repeat(64);},
        draft=>{draft.result.calls.find(row=>row.operation===terminalCall.operation).args.field='caption';},
    ];
    for(const mutate of mutations){
        const tampered=structuredClone(qualified);
        mutate(tampered);
        assert.doesNotMatch(registered.present(tampered,ctx)?.presentation??'',/0\.(960|111)/u);
    }
    function mutateAcceptedSource(change){
        const draft=structuredClone(qualified);
        const observation=draft.result.observations.find(row=>row.operation===terminalCall.operation);
        const {facts}=parseObservation(observation.text,{operation:terminalCall.operation,tool:terminalCall.tool,catalog:ctx.catalog});
        const plain=facts.map(fact=>Object.fromEntries(Object.entries(fact).map(([key,value])=>[key,unboxData(value)])));
        const evidence=plain.find(fact=>fact.concept==='observed-composed-rdf-values');
        const receipt=plain.find(fact=>fact.concept==='cognition-result');
        change(evidence.values);
        receipt.value.values=evidence.values;
        receipt.evidence=evidence.values.citations;
        observation.text=makeSemanticToolObservation({operation:terminalCall.operation,tool:terminalCall.tool,
            outcome:'not-found',facts:plain,catalog:ctx.catalog});
        const accepted=parseObservation(observation.text,{operation:terminalCall.operation,tool:terminalCall.tool,catalog:ctx.catalog});
        const active=draft.result.history.find(row=>row.active&&row.source===terminalCall.tool&&
            row.fact.concept==='observed-composed-rdf-values');
        active.fact=accepted.facts.find(row=>row.concept==='observed-composed-rdf-values');
        return draft;
    }
    const forgedScope=mutateAcceptedSource(values=>{values.scope.omitted=[];});
    const forgedRowRevision=mutateAcceptedSource(values=>{
        const row=values.rows[0].citation;
        row.sourceRevision='0'.repeat(64);
        values.citations.find(citation=>citation.id===row.id).sourceRevision=row.sourceRevision;
    });
    for(const forged of [forgedScope,forgedRowRevision])
        assert.doesNotMatch(registered.present(forged,ctx)?.presentation??'',/0\.960/u);
    const quotedCatalog=session.registered.catalog;
    const quotedOnly=await session.submit({requestText:composeRequest(session,chained('attributed'))});
    assert.doesNotMatch(strategy.present(quotedOnly,{catalog:quotedCatalog})?.presentation??'',/unasserted terminal/u);
    const missing=await buildComposed({seed:external('test.other-no-link','X44')}).submit({requestText:fixed});
    assert.notEqual(missing.status,'solved');
    const binding=solved.result.facts.find(row=>row.concept==='composed-relation-identity');
    const identity=unboxData(binding.identity);
    const {catalogText,invoke}=session.registered;
    const supplied=async mid=>runAgent({catalogText,invoke,requestText:fixed,
        domainContextText:serializeNativeFacts([{...binding,identity:mid}])});
    const alternate=await buildComposed({reverse:true,seed:external('test.other-valid','X47')}).submit({requestText:fixed});
    assert.equal(alternate.status,'solved');
    const alternateBinding=alternate.result.facts.find(row=>row.concept==='composed-relation-identity');
    const changed=await supplied(unboxData(alternateBinding.identity));
    assert.equal(changed.status,'solved');
    assert.ok(!changed.calls.some(call=>call.tool.endsWith('.bind-relation')));
    assert.equal(unboxData(changed.facts.find(row=>row.concept==='verified-composed-property').answer).values[0].term[1],'0.300');
    const wrongRevision=await supplied({...identity,manifestSha256:'0'.repeat(64)});
    assert.notEqual(wrongRevision.status,'solved');
    for(const sop of [chained('description'),chained('weight','weight'),chained('weight','assistant'),
        chained('weight','curator',' time="1822"'),chained().replace('name="Nola"','concept="sculpture" name="Nola"')]){
        const fresh=buildComposed();
        const outcome=await fresh.submit({requestText:composeRequest(fresh,sop)});
        assert.notEqual(outcome.status,'solved',sop);
        assert.ok(!outcome.result.facts.some(row=>row.concept==='verified-composed-property'));
    }
    const width=await session.submit({requestText:composeRequest(session,chained('width'))});
    assert.equal(width.status,'solved');
    assert.deepEqual(unboxData(width.result.facts.find(row=>row.concept==='verified-composed-property').answer)
        .values.map(row=>row.term[1]),['8','9']);
    const bounded='@q semantic-goal.query concept="overflow" possessor=$middle\n'+
        '@middle semantic-goal.query concept="curator" possessor=$owner\n@owner semantic-goal.query name="Nola"';
    const boundedRun=await session.submit({requestText:composeRequest(session,bounded)});
    assert.notEqual(boundedRun.status,'solved');
    const cutoff=unboxData(boundedRun.result.facts.find(row=>row.concept==='observed-composed-rdf-values'&&row.field==='overflow')?.values);
    assert.equal(cutoff.complete,false);
    assert.equal(cutoff.rows.length,32);
    const counted='@q semantic-goal.query concept="write" agent=$owner theme=$n\n'+
        '@owner semantic-goal.query name="Nola"\n@n semantic-goal.query quantity=asked';
    const countRun=await session.submit({requestText:composeRequest(session,counted)});
    const set=countRun.result.facts.find(row=>row.concept==='recorded-relation-set');
    assert.ok(set);
    assert.equal(unboxData(set.collection).values.length,2);
    assert.notEqual(countRun.status,'solved');
    assert.ok(!countRun.result.facts.some(row=>row.concept==='verified-collection-scope'));
    const timeCount=counted.replace('concept="write"','concept="write" tense=past');
    const temporal=await session.submit({requestText:composeRequest(session,timeCount)});
    assert.notEqual(temporal.status,'solved');
    function assertOnlyRecordedRows(run,role){
        assert.notEqual(run.status,'solved');
        const values=run.result.facts.find(row=>row.concept==='observed-composed-rdf-values');
        assert.ok(values);
        const {criteria}=unboxData(values.values);
        const slots=[...criteria.pending,...criteria.criterion.frameSlots,...criteria.criterion.count.slots];
        assert.ok(slots.some(slot=>slot.role===role&&slot.state!=='bound'));
        assert.ok(!run.result.facts.some(row=>['recorded-relation-set','recorded-relation-cardinality',
            'recorded-class-cardinality'].includes(row.concept)));
        assert.ok(!run.result.calls.some(row=>row.tool.startsWith('reason.count-recorded-')));
    }
    assertOnlyRecordedRows(temporal,'tense');
    const temporalView=strategy.present(temporal,{catalog:session.registered.catalog});
    assert.match(temporalView?.presentation??'',/leaf.*square.*tense.*remains open/u);
    assert.doesNotMatch(temporalView.presentation,/count is|at least [0-9]/iu);
    const countScope=counted.replace('quantity=asked','quantity=asked time=1890');
    assertOnlyRecordedRows(await session.submit({requestText:composeRequest(session,countScope)}),'time');
    const filtered=counted.replace('quantity=asked','concept="sculpture" quantity=asked');
    const subset=await session.submit({requestText:composeRequest(session,filtered)});
    assert.ok(subset.result.facts.some(row=>row.concept==='recorded-relation-set'));
    assert.ok(!subset.result.facts.some(row=>['recorded-class-cardinality','recorded-relation-cardinality'].includes(row.concept)));
    assert.ok(!subset.result.calls.some(row=>row.tool.startsWith('reason.count-recorded-')));
    const empty=buildComposed({seed:external('test.empty-set','X47')});
    const emptySet=await empty.submit({requestText:composeRequest(empty,counted)});
    assert.ok(!emptySet.result.facts.some(row=>row.concept==='recorded-relation-cardinality'));
    const reverseCount=counted.replace('agent=$owner theme=$n','agent=$n theme=$owner');
    const inverse=buildComposed({seed:external('test.inverse-set','X48')});
    const inverseResult=await inverse.submit({requestText:composeRequest(inverse,reverseCount)});
    const inverseSet=unboxData(inverseResult.result.facts.find(row=>row.concept==='recorded-relation-set')?.collection);
    assert.equal(inverseSet.direction,'reverse');
    assert.equal(inverseSet.values[0].term[1],fixture+'a');
    const inventory=[['estimate',true],['bounded',true],['quotedOnly',true],
        ['unjoined',true],['comment',false],['mentor',true]].map(([key,declared])=>({
        predicate:key==='comment'?'http://www.w3.org/2000/01/rdf-schema#comment':fixture+key,
        declared,forward:key!=='mentor',reverse:key==='mentor',assertedComponents:['facts']}));
    const [estimate,boundedProperty,quotedProperty,,omittedProperty,mentorProperty]=inventory;
    const hypothesisEvidence=id=>({id,url:'https://example.test/metadata/'+id});
    const mappings=inventory.filter(row=>row!==inventory[3]).flatMap((row,index)=>[{
        property:'P'+(index+1),propertyIri:'urn:test:property/P'+(index+1),claim:'urn:test:claim:P'+(index+1),
        predicate:row.predicate,evidence:['origin','path','claim'].map(role=>hypothesisEvidence(role+index))
    }]);
    mappings.push({...mappings[0],property:'P7',propertyIri:'urn:test:property/P7',claim:'urn:test:claim:P7',
        evidence:['alternate-origin','same-path','alternate-claim'].map(hypothesisEvidence)});
    const hypothesisText=JSON.stringify({version:1,manifest:contentHash(scoped),directClaimsSha256:'e'.repeat(64),
        inventory,mappings,unjoinedMappings:[]});
    const hypothesisAsset={text:hypothesisText,sha256:contentHash(hypothesisText)};
    const hypothesisBackend=createRdfHypothesisBackend({source:provider,pack:hypothesisAsset,manifest:contentHash(scoped)});
    assert.equal(hypothesisBackend.capabilities().inventory.length,6);
    assert.ok(!hypothesisBackend.capabilities().predicates.some(row=>row.predicate===inventory[3].predicate));
    const metadata=await readFile(new URL('../property-hypotheses/goal.sop',import.meta.url),'utf8');
    const query='@ask semantic-goal.query concept="engrave" tense=past agent=$n theme=asked\n@n semantic-goal.query name="Tavia"';
    const projection=projectNamedProperty(query,{text:'Read the source relation.',allowOpenRelations:true});
    const nativeGoals=nativeGoal.split('\n').filter(line=>line.startsWith('@source_focus_named_')||
        line.startsWith('@semantic_property_')).join('\n')+'\n';
    async function probe(predicate,{seed='X41',subject,candidateEdit,reverse=false,backend=hypothesisBackend}={}){
        const reverseRows=reverse?backend.capabilities().predicates.slice().reverse():backend.capabilities().predicates;
        const strategy=createRelationHypothesisStrategy({catalogText:metadata,backends:[{...backend,capabilities:()=>
            ({revision:hypothesisAsset.sha256,predicates:reverseRows})}],openIndex:async()=>({search(_query,eligible){
            const choice=eligible.find(row=>row.predicate===predicate);
            const label=choice.property==='P7'?'narrow origin two':'narrow origin one';
            return {candidates:[{...choice,label,property:'urn:test:property/'+choice.property,...candidateEdit}]};
        }})});
        const {resultMode:_,...ordinary}=provider.tools[1];
        const missProof=semanticTool({...ordinary,parameters:ordinary.parameters.filter(port=>port.name!=='linkedSubject'),
            parameterNeeds:[],run:()=>result({},'No alternative source establishes this relation.',{status:'not-found'})});
        const base=subject?[provider.tools[0],missProof]:provider.tools;
        const definitions=[external(reverse?'test.substitute-link':'test.external-link',seed),...base,...strategy.tools];
        const built=buildToolCatalog(definitions),catalogText=built.catalogText+nativeGoals+strategy.catalogText;
        const session=createThinkingSession({definitions,compiled:{...built,catalogText}});
        const response=subject?await runAgent({catalogText,invoke:session.registered.invoke,requestText:projection.requestText,
            domainContextText:serializeNativeFacts([{...subject,external:unboxData(subject.external),identity:unboxData(subject.identity)}])})
            .then(result=>({status:result.status,effectiveRequestText:projection.requestText,result})):
            await session.submit({requestText:projection.requestText});
        assert.ok(response.result,response.cnlText);
        const trace=response.result.facts.find(row=>row.concept==='scoped-relation-probe-outcome'&&
            unboxData(row.probe)?.hypothesis?.predicate===predicate);
        assert.equal(response.effectiveRequestText,projection.requestText);
        assert.notEqual(response.status,'solved');
        return {response,probe:unboxData(trace?.probe),catalog:session.registered.catalog,visible:strategy.present(response,{catalog:session.registered.catalog})};
    }
    const measured=await probe(estimate.predicate);
    assert.deepEqual(measured.probe.values.map(row=>row.term.slice(1,4)),
        [['0.070',xsd+'decimal',''],['matte',rdf+'langString','en']]);
    assert.equal(measured.probe.values[0].assertions[0].qualifiers[0].object[1],'estimated');
    assert.equal(measured.probe.mappings.length,2);
    assert.match(measured.visible.presentation,/records “recorded measurement” from Tavia to .*narrow origin one.*unconfirmed/u);
    assert.match(measured.visible.presentation,/qualifications/u);
    assert.equal(measured.probe.sourceRelation.predicate,estimate.predicate);
    assert.deepEqual(measured.probe.sourceRelation.labelTerm,['literal','recorded measurement',rdf+'langString','en','en']);
    const labelCitation=measured.probe.sourceRelation.citations[0];
    assert.equal(labelCitation.sourceField,'http://www.w3.org/2000/01/rdf-schema#label');
    assert.ok(measured.visible.citations.some(row=>row.id===labelCitation.id));
    const secondOrigin=await probe(estimate.predicate,{reverse:true});
    assert.deepEqual(secondOrigin.probe.sourceRelation,measured.probe.sourceRelation);
    assert.deepEqual(secondOrigin.probe.values,measured.probe.values);
    assert.match(secondOrigin.visible.presentation,/records “recorded measurement”.*narrow origin two.*unconfirmed/u);
    assert.doesNotMatch(secondOrigin.visible.presentation,/records “narrow origin two”/u);
    const preobserved=measured.response.result.facts.find(row=>row.concept==='linked-source-identity');
    const reused=await probe(estimate.predicate,{subject:preobserved});
    assert.deepEqual(reused.probe.values,measured.probe.values);
    assert.ok(!reused.response.result.calls.some(call=>call.tool==='test.link-external-id'),JSON.stringify(reused.response.result.calls.map(call=>[call.tool,call.args.entity,call.args.name])));
    const revised=await probe(estimate.predicate,{seed:'X47',reverse:true});
    assert.equal(revised.probe.values[0].term[1],'0.501');
    const long=await probe(estimate.predicate,{seed:'X49'});
    assert.ok(longSubject.length>240);
    assert.deepEqual(long.probe.subject.term,['iri',longSubject]);
    assert.ok(long.probe.subject.id.length<=240);
    assert.equal(long.probe.values[0].term[1],'0.800');
    const rdfCitations=long.probe.evidence.map(row=>row.id);
    assert.ok(rdfCitations.includes(long.probe.subject.id));
    assert.ok(rdfCitations.includes(long.probe.values[0].assertions[0].citation.id));
    assert.ok(long.visible.citations.some(row=>row.id===long.probe.subject.id));
    assert.ok(long.visible.citations.some(row=>row.id===long.probe.values[0].assertions[0].citation.id));
    const unavailable=await probe(estimate.predicate,{seed:'X44'});
    assert.ok(!unavailable.response.result.calls.some(call=>call.tool.endsWith('.probe-hypothesis')));
    const mismatch=await probe(estimate.predicate,{candidateEdit:{claim:'urn:test:claim:wrong'}});
    assert.equal(mismatch.probe.reason,'unconfirmed-mapping');
    const realCall=measured.response.result.calls.find(call=>call.tool===hypothesisBackend.tool.name);
    let attemptedSourceOpen=false;
    const isolated=createRdfHypothesisBackend({source:{...provider,open(){attemptedSourceOpen=true;return provider.open();}},
        pack:hypothesisAsset,manifest:contentHash(scoped)});
    const wrongRevisionSop=await isolated.tool.run({...realCall.args,hypothesis:{...realCall.args.hypothesis,revision:'0'.repeat(64)}},
        {catalog:measured.catalog,operationId:'wrong-metadata-revision'});
    assert.match(wrongRevisionSop,/unconfirmed-mapping/u);
    assert.equal(attemptedSourceOpen,false);
    const limited=await probe(boundedProperty.predicate);
    assert.equal(limited.probe.reason,'cutoff');
    assert.equal(limited.probe.values.length,8);
    assert.equal(limited.probe.sourceRelation.label,undefined);
    assert.match(limited.visible.presentation,/records “urn:example:rdf:bounded” from Tavia/u);
    const inverseProbe=await probe(mentorProperty.predicate,{seed:'X50'});
    assert.equal(inverseProbe.probe.sourceRelation.direction,'reverse');
    assert.match(inverseProbe.visible.presentation,/“recorded guidance” from urn:example:rdf:a to Tavia/u);
    const quoted=await probe(quotedProperty.predicate);
    assert.equal(quoted.probe.reason,'scoped-source-miss');
    const omitted=await probe(omittedProperty.predicate);
    assert.equal(omitted.probe.reason,'cutoff');
    assert.equal(omitted.probe.predicateCovered,false);
    const store=provider.open();
    const {readExternalRdfIdentity}=await import('./linked-identity.mjs');
    assert.deepEqual(readExternalRdfIdentity(store,undefined,{source:'synthetic'}),{reason:'invalid-external-identity'});
    assert.equal(store.resolveIdentity('Weight').status,'invalid');
    assert.equal(store.readPredicate({
        iri:fixture+'a',release:store.release,manifestSha256:store.manifestSha256
    },'http://www.w3.org/2000/01/rdf-schema#comment').complete,false);
    const {openPositiveRdfSource}=await import('./store.mjs');
    assert.throws(()=>openPositiveRdfSource({directory,manifestSha256:contentHash(scoped),
        requiredComponents:['facts','taxonomy']}),/incomplete RDF release manifest/u);
    await writeFile(join(directory,'omitted.json'),census+' ');
    assert.throws(()=>openPositiveRdfSource({directory,manifestSha256:contentHash(scoped),
        requiredComponents:['facts','taxonomy','meta']}),/census checksum/u);
});

test('the common semantic property demand preserves exact RDF evidence without closing an open relation',integration,async t=>{
    const dir=await mkdtemp(join(tmpdir(),'rdf-open-property-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const descriptor=await release(dir,join(dir,'recorded'),{
        facts:head+`e:scribe e:produced e:token, e:plaque; e:finish "matte" .
e:plaque e:attributedCategory e:Inscription .`,
        labels:head+'e:scribe rdfs:label "Ember Vale"@en .',
        taxonomy:head+`e:finishShape rdfs:label "Finish"@en; <http://www.w3.org/ns/shacl#path> e:finish .
e:surfaceShape rdfs:label "Surface Finish"@en; <http://www.w3.org/ns/shacl#path> e:finish .
e:tokenShape rdfs:label "Engrave"@en; <http://www.w3.org/ns/shacl#path> e:produced .`,
        meta:head+'<< e:scribe e:produced e:token >> e:scope "attributed" .'
    });
    const frame='@engraving rdf-source.composition-frame relation="engrave" anchor_role="agent" answer_role="theme" '+
        'predicate="urn:example:rdf:produced" direction="forward" provenance="https://example.test/source-role-policy"\n';
    const {loadSchema,checkCircuit}=await import(pathToFileURL(resolve(checker)).href);
    function setup(configured){
        const profile=propertyProfile('fixture.open-relation').trimEnd()+(configured?' related_frame=$engraving\n'+frame:'\n');
        assert.deepEqual(checkCircuit(profile,loadSchema(semantics)),[]);
        const source=createRdfPropertySource(profile,descriptor);
        t.after(()=>source.close());
        const tools=source.tools, built=buildToolCatalog(tools);
        const goals=nativeGoal.split('\n').filter(line=>line.startsWith('@source_focus_named_')||
            line.startsWith('@semantic_property_')).join('\n')+'\n';
        const session=createThinkingSession({definitions:tools,compiled:{...built,catalogText:built.catalogText+goals}});
        return {source,session};
    }
    const person='\n@named semantic-goal.query name="Ember" name="Vale"\n';
    const direct='@q semantic-goal.query concept="engrave" tense=past agent=$named theme=asked'+person;
    const counted='@q semantic-goal.query concept="engrave" tense=past agent=$named theme=$target time=1890'+person+
        '@target semantic-goal.query concept="inscription" quantity=asked\n';
    const reversed='@q semantic-goal.query concept="engrave" tense=past agent=asked theme=$named'+person;
    const possessive='@q semantic-goal.query concept="finish" possessor=$named'+person;
    const input=sop=>({sop,text:'Read the source record.',syntax:''});
    async function execute(setup,sop){
        const request=projectNamedProperty(sop,{...input(sop),allowOpenRelations:true});
        assert.ok(request,sop);
        assert.equal(request.evidence.originalSemanticGoal,sop);
        const response=await setup.session.submitText(request.requestText);
        return {request,response};
    }
    const unconfigured=setup(false);
    const rejected=await execute(unconfigured,direct);
    assert.notEqual(rejected.response.status,'solved');
    const miss=rejected.response.result.facts.find(row=>row.concept==='cognition-result'&&row.tool==='fixture.open-relation');
    assert.equal(unboxData(miss.value).reason,'rdf-unconfirmed-relation-mapping');
    assert.ok(!rejected.response.result.facts.some(row=>row.concept==='sourced-rdf-values'));
    const configured=setup(true);
    const exact=await execute(configured,possessive);
    assert.equal(exact.response.status,'solved');
    assert.equal(unboxData(exact.response.result.facts.find(row=>row.concept==='verified-source-property').typedValues)[0].term[1],'matte');
    const related='@q semantic-goal.query concept="finish" property="surface" purpose=$named'+person;
    const relatedRun=await execute(configured,related);
    assert.notEqual(relatedRun.response.status,'solved');
    const relatedFact=relatedRun.response.result.facts.find(row=>row.concept==='sourced-rdf-values');
    assert.equal(unboxData(relatedFact.typedValues)[0].term[1],'matte');
    assert.ok(unboxData(relatedFact.scope).pending.some(row=>row.role==='purpose'));
    for(const sop of [direct,counted]){
        const run=await execute(configured,sop);
        assert.equal(run.request.intent,'answer.semantic-source-property');
        assert.notEqual(run.response.status,'solved');
        assert.ok(!run.response.result.facts.some(row=>row.concept==='verified-semantic-property'));
        const observed=run.response.result.facts.find(row=>row.concept==='sourced-rdf-values');
        const scope=unboxData(observed.scope);
        assert.equal(scope.interpretation.originalSemanticGoal,sop);
        assert.ok(scope.pending.some(row=>row.role==='relation interpretation'));
        assert.ok(scope.pending.some(row=>row.role==='tense'));
        if(sop===counted)for(const role of ['requested class','requested count','time'])
            assert.ok(scope.pending.some(row=>row.role===role),role);
        const values=unboxData(observed.typedValues);
        assert.deepEqual(values.map(row=>row.term[1]),[fixture+'token',fixture+'plaque']);
        assert.equal(values[0].qualifiers[0].object[1],'attributed');
        const visible=configured.source.present(run.response,{catalog:configured.session.registered.catalog});
        assert.match(visible?.presentation??'',/requested value stays open/u);
    }
    const wrongRole=await execute(configured,reversed);
    assert.notEqual(wrongRole.response.status,'solved');
    assert.ok(!wrongRole.response.result.facts.some(row=>row.concept==='sourced-rdf-values'));
    const wrong=await configured.session.submitText(namedCatalogRequest(input(direct),{entity:'ember vale',attribute:'finish'},
        'answer.semantic-source-property'));
    assert.notEqual(wrong.status,'solved');
    const wrongBinding=wrong.result.facts.find(row=>row.concept==='cognition-result'&&row.tool==='fixture.open-relation');
    assert.equal(unboxData(wrongBinding.value).reason,'rdf-property-scope');
});

test('scoped RDF collection providers preserve exact days, membership, qualifiers and complete recorded emptiness',integration,async t=>{
    const directory=await mkdtemp(join(tmpdir(),'rdf-obligations-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    const longId=fixture+'survey-'+'station'.repeat(42);
    const data=head+`e:archivist rdfs:label "North Archive"@en .
e:empty rdfs:label "Empty Archive"@en .
e:ambiguous rdfs:label "North Archive"@fr .
e:Special rdfs:subClassOf e:Report .
<${longId}> a e:Special; e:loggedAt e:archivist; e:observedOn "2023-07-03"^^xsd:date .
e:b a e:Report; e:loggedAt e:archivist; e:observedOn "2022-02-28"^^xsd:date .`;
    const config=(provider='ether',limit=16)=>`@scope rdf-obligation.profile name="${provider}" component="facts" component="meta" language="en" limit=${limit}
@relation rdf-obligation.relation predicate="${fixture}loggedAt" orientation="inverse"
@class rdf-obligation.class iri="${fixture}Report"
@day rdf-obligation.date predicate="${fixture}observedOn" datatype="${xsd}date" basis="gregorian-civil-day"
`;
    const vocabularyText=`@frame qo.frame predicate="log" anchor_role="location" answer_role="theme" relation="${fixture}loggedAt" orientation="inverse" date_field="${fixture}observedOn"
@class qo.class term="report" class_key="${fixture}Report"
@order qo.order key="most" term="late" direction="max"
@window qo.temporal relation="after" comparison="after"
`;
    const [typesText,goalsText]=await Promise.all(['types.sop','goals.sop'].map(file=>readFile(
        new URL('../typed-obligations/'+file,import.meta.url),'utf8')));
    const query=(label='North Archive')=>`@root semantic-goal.query concept="report" property=$event most="late"
@event semantic-goal.query concept="log" location=$location time=$window
@location semantic-goal.query ${label.split(' ').map(part=>'name='+JSON.stringify(part)).join(' ')}
@window semantic-goal.query concept="date" relation=after theme="2020-01-01"`;
    const base=await release(directory,join(directory,'base'),{
        facts:data,meta:head+'<< e:phantom e:loggedAt e:archivist >> e:qualifier "unasserted" .'
    });
    const different=await release(directory,join(directory,'different'),{
        facts:data.replace('2023-07-03','2021-07-03'),meta:''
    },'Fixture 2');
    const uncertain=await release(directory,join(directory,'uncertain'),{
        facts:data.replace('e:b a e:Report;', 'e:b')+`
e:timezone a e:Report; e:loggedAt e:archivist; e:observedOn "2028-01-12Z"^^xsd:date .
e:several a e:Report; e:loggedAt e:archivist; e:observedOn "2028-01-12"^^xsd:date, "2029-01-12"^^xsd:date .
e:imprecise a e:Report; e:loggedAt e:archivist; e:observedOn "2030"^^xsd:gYear .
e:contextual a e:Report; e:loggedAt e:archivist .
e:many a e:Report; e:loggedAt e:archivist; e:observedOn ${Array.from({length:9},(_,i)=>'"2021-01-0'+(i+1)+'"^^xsd:date').join(', ')} .
e:deep a e:Step0; e:loggedAt e:archivist .
e:oversized a e:Report; e:loggedAt e:archivist; e:observedOn "${'q'.repeat(33_000)}" .
${Array.from({length:9},(_,i)=>'e:Step'+i+' rdfs:subClassOf e:Step'+(i+1)+' .').join('\n')}
e:Step9 rdfs:subClassOf e:Report .`,
        meta:head+`<< e:b e:observedOn "2022-02-28"^^xsd:date >> e:qualifier "contested" .
<< e:contextual rdf:type e:Report >> e:qualifier "conditional" .`
    });
    const qualified=await release(directory,join(directory,'qualified'),{
        facts:data,meta:head+'<< e:b e:loggedAt e:archivist >> e:qualifier "past" .'
    });
    async function run(descriptor,profileText,label,overrides={}){
        const source=openRdfObligationSource({...descriptor,profileText});
        try{
            const strategy=createTypedObligationStrategy({vocabularyText,typesText,goalsText,...source,...overrides});
            const definitions=[...source.tools,...strategy.tools].reverse();
            const session=createThinkingSession({definitions,compiled:compileTypedObligationCatalog(definitions,strategy)});
            const projected=strategy.project(query(label));
            assert.ok(projected.requestText,JSON.stringify(projected));
            const response=await session.submit({requestText:projected.requestText,executionConstraints:{readOnly:true}});
            return {response,run:response.result,catalog:session.registered.catalog,
                shown:strategy.present(response,{catalog:session.registered.catalog}),terminal:response.result.facts.find(row=>row.concept==='qo-verified-extremum')};
        }finally{source.close();}
    }
    const first=await run(base,config());
    assert.equal(first.response.status,'solved',first.response.cnlText);
    assert.deepEqual(unboxData(first.terminal.winners),[longId]);
    assert.equal(first.terminal.revision,base.manifestSha256);
    assert.equal(first.terminal.bestDate,'2023-07-03');
    assert.deepEqual(unboxData(first.run.facts.find(row=>row.concept==='qo-enumerated-set').items),[fixture+'b',longId]);
    assert.ok(first.shown.citations.some(row=>row.sourceField==='http://www.w3.org/2000/01/rdf-schema#subClassOf'));
    const substitute=await run(base,config('renamed'));
    assert.deepEqual(unboxData(substitute.terminal.winners),[longId]);
    assert.ok(substitute.run.calls.some(call=>call.tool==='renamed.classes'));
    const ambiguous=await run(base,config().replace('language="en"','language="en" language="fr"'));
    assert.equal(ambiguous.terminal,undefined);
    const choices=ambiguous.run.facts.find(row=>row.concept==='qo-identity-ambiguity');
    assert.equal(choices.revision,base.manifestSha256);
    assert.deepEqual(unboxData(choices.candidates),[fixture+'archivist',fixture+'ambiguous']);
    assert.ok(!ambiguous.run.calls.some(call=>call.tool.endsWith('.enumerate')));
    assert.match(ambiguous.shown?.presentation,/competing identities/u);
    assert.equal(ambiguous.shown?.citations.length,2);
    const changed=await run(different,config('renamed'));
    assert.deepEqual(unboxData(changed.terminal.winners),[fixture+'b']);
    assert.notEqual(changed.terminal.revision,first.terminal.revision);
    const empty=await run(base,config(),'Empty Archive');
    assert.equal(empty.terminal.empty,true);
    assert.match(empty.shown.presentation,/source collection has no qualifying records/);
    assert.ok(empty.shown.citations.length);
    const unknown=await run(base,config(),'Absent Archive');
    assert.equal(unknown.terminal,undefined);
    assert.ok(!unknown.run.calls.some(call=>call.tool.endsWith('.enumerate')));
    const unresolved=await run(uncertain,config());
    assert.equal(unresolved.terminal,undefined);
    const decisions=unboxData(unresolved.run.facts.find(row=>row.concept==='qo-class-evidence').decisions);
    assert.ok(!decisions.some(row=>row.entity===fixture+'b'));
    const dates=unboxData(unresolved.run.facts.find(row=>row.concept==='qo-date-evidence').dates);
    assert.ok(!dates.some(row=>[fixture+'b',fixture+'timezone',fixture+'several',fixture+'imprecise'].includes(row.entity)));
    function unknownRows(operation){
        const receipt=unresolved.run.observations.find(row=>row.tool.endsWith('.'+operation));
        const {facts}=parseObservation(receipt.text,{operation:receipt.operation,tool:receipt.tool,catalog:unresolved.catalog});
        const raw=unboxData(facts.find(row=>row.concept==='cognition-result').value).sourceObservation;
        assert.equal(raw.release.manifestSha256,uncertain.manifestSha256);
        return new Map(raw.unknown.map(row=>[row.entity,row]));
    }
    const unknownClasses=unknownRows('classes');
    assert.deepEqual(unknownClasses.get(fixture+'b').reasons,['type-proof-not-established','no-recorded-type-rows']);
    assert.ok(unknownClasses.get(fixture+'deep').reasons.includes('type-traversal-limit'));
    assert.ok(unknownClasses.get(fixture+'contextual').reasons.includes('qualified-type-path'));
    assert.ok(!decisions.some(row=>row.entity===fixture+'contextual'||row.entity===fixture+'deep'));
    const typeRow=unknownClasses.get(fixture+'contextual').observations[0];
    assert.equal(typeRow.qualifiers[0].object[1],'conditional');
    assert.equal(typeRow.subject[1],fixture+'contextual');
    const unknownDates=unknownRows('dates');
    for(const [entity,reason] of [['b','qualified-date'],['timezone','invalid-or-unsupported-day'],
        ['several','conflicting-dates'],['imprecise','imprecise-date'],['contextual','no-recorded-date-rows'],
        ['many','date-row-limit']]){
        assert.ok(unknownDates.get(fixture+entity).reasons.includes(reason),reason);
        assert.ok(!dates.some(row=>row.entity===fixture+entity));
    }
    const over=unknownDates.get(fixture+'oversized');
    assert.deepEqual(over.reasons,['invalid-or-unsupported-day']);
    assert.equal(over.rowsOmitted,true);
    assert.deepEqual(over.observations,[]);
    const observedDate=unknownDates.get(fixture+'b').observations[0];
    assert.equal(observedDate.object[1],'2022-02-28');
    assert.equal(observedDate.qualifiers[0].object[1],'contested');
    assert.ok(Number.isInteger(observedDate.qualifiers[0].citation.ordinal));
    for(const [descriptor,profile] of [[qualified,config()],[base,config('limited',1)]]){
        const pending=await run(descriptor,profile);
        assert.equal(pending.terminal,undefined);
        const observed=pending.run.facts.find(row=>row.concept==='qo-enumerated-set');
        assert.equal(observed.enumerationComplete,descriptor===qualified);
        assert.equal(pending.run.facts.find(row=>row.concept==='qo-scope').scopeVerified,false);
        if(descriptor===qualified)assert.deepEqual(unboxData(observed.items),[fixture+'b',longId]);
        const observation=pending.run.observations.find(row=>row.tool.endsWith('.enumerate'));
        assert.match(observation.text,/sourceObservation/u);
        if(descriptor===qualified){
            assert.match(observation.text,/qualifier/u);
            assert.match(observation.text,/past/u);
            assert.doesNotMatch(pending.shown?.presentation??'',/confirmed qualifying/u);
        }
    }
    const foreign=await run(base,config(),undefined,{revision:different.manifestSha256});
    assert.equal(foreign.terminal,undefined);
    assert.ok(!foreign.run.calls.some(call=>call.tool.startsWith('ether.')));
    const inapplicable=await run(base,config().replace('orientation="inverse"','orientation="forward"'));
    assert.equal(inapplicable.terminal,undefined);
    assert.ok(!inapplicable.run.calls.some(call=>call.tool.endsWith('.enumerate')));
    for(const [key,operation] of [['class_key','classes'],['date_field','dates']]){
        const profile=vocabularyText.replace(new RegExp(key+'="[^"]+"','u'),key+'="urn:undeclared"');
        const noCapability=await run(base,config(),undefined,{vocabularyText:profile});
        assert.equal(noCapability.terminal,undefined);
        assert.ok(!noCapability.run.calls.some(call=>call.tool.endsWith('.'+operation)));
    }
    assert.throws(()=>openRdfObligationSource({...base,profileText:config().replace(' component="meta"','')}),/all release components/);
});
