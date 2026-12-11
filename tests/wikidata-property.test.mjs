import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {buildPropertyVocabulary} from '../knowledge/wikidata-property/build.mjs';
import {openPropertyVocabulary,predicates} from '../knowledge/wikidata-property/index.mjs';
import {decodeShard,encodeShard} from '../knowledge/wikidata-property/wires.mjs';
import {propertyVocabularyTools} from '../knowledge/wikidata-property/tool.mjs';
import {buildToolCatalog} from '../tools/default/catalog.mjs';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {createValueWriter,emitSemantic} from '../lib/values.mjs';
import {unboxData} from '../lib/terms.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const rdf=value=>({type:'uri',value});
const label=value=>({type:'literal',value,'xml:lang':'en'});
const property=id=>rdf('http://www.wikidata.org/entity/'+id);
const publisher='Wikidata Query Service',license='CC0-1.0';
const datatype=rdf('http://wikiba.se/ontology#WikibaseItem');

async function fixture(directory,names){
    const [first,second]=names;
    const a=property('P88001'),b=property('P99002'),missing=property('P99003');
    const claim=rdf('http://different.example.test/direct/linked-property');
    const data={
        properties:{query:'query.rq',rows:[
            {property:a,label:label(first),description:label('Text with an embedded "\\ character.\nSecond line.'),datatype},
            {property:b,label:label(second),datatype,equivalent:rdf('https://example.test/vocab/property')},
        ]},
        vocabulary:{query:'vocabulary.rq',rows:[
            {property:a,predicate:rdf(predicates.label),object:label(first)},
            {property:a,predicate:rdf(predicates.alias),object:label('catalogued connection')},
            {property:b,predicate:rdf(predicates.alias),object:label('catalogued connection')},
            {property:a,predicate:rdf('http://www.wikidata.org/prop/direct/P1647'),object:missing},
            {property:a,predicate:rdf('urn:fixture:predicate'),object:{type:'typed-literal',value:'+001.0',datatype:'urn:fixture:datatype'}},
        ]},
        'direct-claims':{query:'direct-claims.rq',rows:[{property:a,directClaim:claim}]},
    };
    const files={constraints:{error:'Incomplete fixture response'}};
    for(const [name,{query,rows}] of Object.entries(data)){
        const variables=[...new Set(rows.flatMap(Object.keys))];
        const text='SELECT '+variables.map(key=>'?'+key).join(' ')+' WHERE {}\n';
        const payload=JSON.stringify({head:{vars:variables},results:{bindings:rows}});
        await writeFile(join(directory,name+'.json'),payload);
        await writeFile(join(directory,query),text);
        files[name]={query:text.trim(),sha256:sha(payload),bytes:Buffer.byteLength(payload),rows:rows.length};
    }
    await writeFile(join(directory,'intake.json'),JSON.stringify({publisher,license,endpoint:'https://query.wikidata.org/sparql',files}));
    await writeFile(join(directory,'direct-claims-intake.json'),JSON.stringify({...files['direct-claims'],license}));
    return {data,claim:claim.value};
}

test('canonical vocabulary wires retain exact Unicode, typed lexical forms and source occurrence',()=>{
    const source={publisher,license,name:'vocabulary',sha256:'f'.repeat(64)};
    const rows=[{property:property('P88001'),predicate:rdf('urn:test:predicate'),
        object:{type:'literal',value:'two lines\n“雪”','xml:lang':'en-GB'}}];
    const text=encodeShard(rows,source,7);
    assert.deepEqual(decodeShard(text,source,7).rows,rows);
    assert.throws(()=>decodeShard(text,{...source,sha256:'e'.repeat(64)},7),/provenance/u);
    assert.throws(()=>decodeShard(text,source,6),/row/u);
});

test('derived store conserves all bindings and direct IRIs, with stable under-source ambiguity and tool candidates',async t=>{
    const directory=await mkdtemp(join(tmpdir(),'wd-property-'));
    t.after(()=>rm(directory,{recursive:true,force:true}));
    for(const names of [['Verified manifest reference','Manifest membership'],['Transit record origin','Cargo donor link']]){
        const {data,claim}=await fixture(directory,names);
        const output=join(directory,names[0].split(' ')[0]);
        const first=await buildPropertyVocabulary({input:directory,output,chunkSize:2,sourceManifest:null});
        const second=await buildPropertyVocabulary({input:directory,output:output+'-repeat',chunkSize:2,sourceManifest:null});
        assert.equal(first.dbDigest,second.dbDigest);
        await assert.rejects(buildPropertyVocabulary({input:directory,output,sourceManifest:null}),/already exists/u);
        await assert.rejects(buildPropertyVocabulary({input:directory,output:output+'-bad'}),/Pinned vocabulary input mismatch/u);
        assert.equal(await readFile(join(output,'release.sop'),'utf8'),await readFile(join(output+'-repeat','release.sop'),'utf8'));
        assert.equal(first.counts.source_rows,8);
        assert.equal(first.counts.unresolved_property_references,1);
        assert.equal(first.counts.missing_direct_claim,1);
        const store=openPropertyVocabulary(join(output,'properties.sqlite'),{expectedRelease:first.release});
        try {
            assert.equal(store.search(names[0]).candidates[0].id,'P88001');
            const ambiguous=store.search('catalogued connection');
            assert.deepEqual(ambiguous.candidates.map(row=>row.id),['P88001','P99002']);
            assert.equal(ambiguous.ambiguous,true);
            assert.equal(store.search(claim).candidates[0].id,'P88001');
            assert.equal(store.search(claim).candidates[0].notes.directClaim[0].value,claim);
            assert.deepEqual(store.search('http://www.wikidata.org/prop/direct/P88001').candidates,[]);
            const children=store.relations(property('P99003').value,'http://www.wikidata.org/prop/direct/P1647',{reverse:true});
            assert.equal(children.rows[0].subject,property('P88001').value);
            assert.equal(children.rows[0].object.value,property('P99003').value);
            assert.equal(children.rows[0].citation.source,'vocabulary');
            assert.equal(store.search('catalogued connection',{limit:1}).complete,false);
            const observed=[];
            let after;
            do{
                const page=store.read('P88001',{after,limit:2});
                observed.push(...page.rows.map(row=>row.binding));
                after=page.next;
            }while(after);
            assert.deepEqual(observed,Object.values(data).flatMap(row=>row.rows).filter(row=>row.property.value.endsWith('/P88001')));

            const definitions=propertyVocabularyTools;
            const built=buildToolCatalog(definitions);
            const catalogText=built.catalogText+`
@search goal.intent concept="consider.property"
@needed kb.pattern concept="source-property-candidates" criterion=?topic
@want goal.want intent=$search pattern=$needed order=1
`;
            const session=createThinkingSession({definitions,compiled:{...built,catalogText},context:{propertyVocabulary:store}});
            const writer=createValueWriter('criterion');
            const topic=writer.lower('topic','catalogued connection');
            const reply=await session.submit({requestText:emitSemantic([
                {id:{$ref:'g'},type:'semantic-goal.task',concept:'consider.property',agent:'assistant',topic},...writer.wires
            ])});
            assert.equal(reply.status,'solved',reply.cnlText);
            const observation=reply.result.facts.find(row=>row.concept==='cognition-result');
            assert.equal(observation.epistemic,'candidate');
            assert.ok(unboxData(observation.evidence).length);
        }finally{store.close();}
    }
});
