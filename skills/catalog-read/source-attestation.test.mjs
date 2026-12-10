import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {result} from '../../tools/default/reasoning-common.mjs';
import {buildToolCatalog,registerToolDefinitions} from '../../tools/default/catalog.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {attestedCatalogTool,sourceAttestationWindow} from './attested-tools.mjs';
import {createCatalogFactReader} from './index.mjs';
import {declareFocusedCatalog,namedCatalogTool,readCatalogGoalResult} from './native-focus.mjs';
import {collectSourceMentions,mentionScope} from './source-attestation.mjs';

const first='@g semantic-goal.query concept="learn" tense=past agent=$q1 manner=asked\n'+
    '@q1 semantic-goal.query name="Ada" name="Lovelace"';
const introduction={sop:first,text:'How did Ada Lovelace learn?',turn:1,scope:mentionScope};
const utterance='Where was she born?';
const open='@g semantic-goal.query concept="bear" tense=past theme=$q1 location=asked\n'+
    '@q1 semantic-goal.query quantity=1 animacy=human';

test('only literal public mentions are candidate facts and retain exact user offsets',()=>{
    const [candidate]=collectSourceMentions(introduction);
    assert.equal(candidate.attestation.original.slice(candidate.attestation.start,candidate.attestation.end),'Ada Lovelace');
    assert.equal(candidate.attestation.epistemic,'user-attested');
    for(const invalid of [{scope:'private-source'},{text:'How did my Ada Lovelace learn?'},
        {text:'How did Ada learn?'},{sop:first+'\n@unused semantic-goal.query name="Ada"'}]) {
        assert.deepEqual(collectSourceMentions({...introduction,...invalid}),[]);
    }
});

test('a scoped open semantic role binds one attested source candidate without proving its property',async()=>{
    const read=path=>readFile(new URL(path,import.meta.url),'utf8');
    const [source,goals,attested,pronouns,grammar]=await Promise.all(['pantheon.sop','native-goals.sop','attested-goals.sop',
        '../source-dialogue-grammar/grammar/pronouns.sop','reference-forms.sop'].map(read));
    const definitions=[namedCatalogTool,{...attestedCatalogTool,name:'public.auditable-capability'}].map(semanticTool);
    const compiled=declareFocusedCatalog({...buildToolCatalog(definitions),catalogAttestationText:attested},goals);
    const citation={id:'974',url:'https://example.org/open-catalog/974',source:'test-records',sourceRevision:'1'};
    for(const [mentions,status]of [
        [[], 'blocked'],
        [collectSourceMentions(introduction),'solved'],
        [[...collectSourceMentions(introduction),...collectSourceMentions({...introduction,
            sop:first.replace('Ada','Mary').replace('Lovelace','Somerville'),
            text:'How did Mary Somerville learn?'}).map(row=>({...row,slot:1}))],'needs_input']
    ]) {
        let searches=0;
        const catalogFacts=createCatalogFactReader({source,referenceGrammar:pronouns+'\n'+grammar,
            open:()=>({lookup({entity,attribute}) {
                searches++;
                assert.equal(entity,'Ada Lovelace');
                assert.equal(attribute,'birthplace');
                return {status:'ok',entity:{id:'974',name:entity},attribute,values:[{value:'London'}],citations:[citation]};
            }})});
        const session=createThinkingSession({compiled,definitions,context:{catalogFacts}});
        session.dialogue.remember({domainContextText:serializeNativeFacts([sourceAttestationWindow(2),...mentions])});
        catalogFacts.beginTurn(2);
        const lowered=catalogFacts.lowerAttested(open,{text:utterance,turn:2});
        assert.equal(lowered.evidence.attestedDemand.role,'theme');
        const response=await session.submitText(lowered.requestText);
        assert.equal(response.status,status,response.cnlText);
        assert.equal(searches,status==='solved'?1:0);
        if(status==='solved') {
            const receipt=readCatalogGoalResult(response);
            assert.equal(receipt.value.citations[0].id,'974');
            assert.equal(receipt.epistemic,'observed');
            assert.equal(receipt.value.recovery.epistemic,'hypothesis');
            assert.equal(receipt.value.recovery.original,open);
            assert.match(receipt.value.recovery.proposed,/name="Ada" name="Lovelace"/u);
            const result=response.result.facts.find(fact=>fact.concept==='attested-source-property');
            assert.equal(result.attestation.$data.name,'Ada Lovelace');
            assert.equal(result.textValue,'London');
        }
    }
});

test('a named mention and open role can lead to an independently verified public article after an indexed miss',async()=>{
    const read=path=>readFile(new URL(path,import.meta.url),'utf8');
    const [source,goals,attested,pronouns,grammar]=await Promise.all(['pantheon.sop','native-goals.sop','attested-goals.sop',
        '../source-dialogue-grammar/grammar/pronouns.sop','reference-forms.sop'].map(read));
    const {attestedPassageTools}=await import('./attested-passage.mjs');
    const definitions=[namedCatalogTool,attestedCatalogTool,...attestedPassageTools].map(semanticTool);
    const compiled=declareFocusedCatalog({...buildToolCatalog(definitions),catalogAttestationText:attested},goals);
    const candidate=collectSourceMentions(introduction);
    for(const [line,asserts,status]of [
        ['Ada Lovelace was born in London.',true,'not-found'],
        ['Ada Lovelace was educated in London.',false,'not-found'],
        ['Ada Lovelace was born in London.',false,'ambiguous']
    ]) {
        const catalogFacts=createCatalogFactReader({source,referenceGrammar:pronouns+'\n'+grammar,
            open:()=>({lookup:()=>({status,candidates:[]})})});
        const passage={id:'article-2',title:'Ada Lovelace',source:'public reference',sourceRevision:'1',
            url:'https://example.org/articles/lovelace',text:line};
        const session=createThinkingSession({compiled,definitions,context:{catalogFacts,
            passageSearch:async()=>({async search(terms) {
                assert.equal(status,'not-found');
                assert.equal(terms,'Ada Lovelace birthplace');
                return {passages:[passage]};
            }}),passageQA:async()=>({async answer(request) {
                assert.equal(request.question,utterance);
                const start=line.indexOf('London');
                return {status:'answered',answer:'London',confidence:1,
                    evidence:{passageId:passage.id,start,end:start+6}};
            }})}});
        session.dialogue.remember({domainContextText:serializeNativeFacts([sourceAttestationWindow(2),...candidate])});
        catalogFacts.beginTurn(2);
        const lowered=catalogFacts.lowerAttested(open,{text:utterance,turn:2});
        const outcome=await session.submitText(lowered.requestText);
        assert.equal(outcome.status==='solved',asserts,outcome.cnlText);
        assert.equal(outcome.result.facts.some(row=>row.concept==='attested-property-span-candidate'),status==='not-found');
        assert.equal(outcome.result.facts.some(row=>row.concept==='attested-source-property'),asserts);
        if(asserts)assert.equal(readCatalogGoalResult(outcome).value.citations[0].id,passage.id);
    }
});

test('the same attested goal accepts a substituted source provider or supplied intermediate by contract',async()=>{
    const read=path=>readFile(new URL(path,import.meta.url),'utf8');
    const [source,goals,attested,pronouns,grammar]=await Promise.all(['pantheon.sop','native-goals.sop','attested-goals.sop',
        '../source-dialogue-grammar/grammar/pronouns.sop','reference-forms.sop'].map(read));
    const {attestedPassageTools}=await import('./attested-passage.mjs');
    const [retrieve,propose,verify]=attestedPassageTools;
    const catalogFacts=createCatalogFactReader({source,referenceGrammar:pronouns+'\n'+grammar,open:()=>undefined});
    catalogFacts.beginTurn(2);
    const {requestText}=catalogFacts.lowerAttested(open,{text:utterance,turn:2});
    const seed=[sourceAttestationWindow(2),...collectSourceMentions(introduction)];
    const passage={id:'reference-a',title:'Ada Lovelace',source:'public reference',sourceRevision:'3',
        url:'https://example.org/reference-a',text:'Ada Lovelace was born in London.'};
    const payload={passages:[passage]};
    const concept=retrieve.observedFacts[0].concept;
    const alternative={...retrieve,name:'proof.materialize-source',
        run(input,{parameters:{attestation,field}}) {
            return result(payload,'Source candidate.',{epistemic:'candidate',
                facts:[{concept,input,attestation,field,value:payload}]});
        }};
    let intermediate;
    for(const arm of ['registered','substitute','supplied','supplied-wrong-field']) {
        const retrieval=arm==='registered'?[retrieve]:arm==='substitute'?[alternative]:[];
        // Retain the fact schema without advertising an unavailable retrieval
        // capability when a candidate observation is supplied directly.
        const schemaOnly={...propose,observedFacts:[...propose.observedFacts,
            {...retrieve.observedFacts[0],provide:false,outcomes:[]}]};
        const definitions=[namedCatalogTool,attestedCatalogTool,...retrieval,retrieval.length?propose:schemaOnly,verify].map(semanticTool);
        const compiled=declareFocusedCatalog({...buildToolCatalog(definitions),catalogAttestationText:attested},goals);
        const {catalog,invoke}=registerToolDefinitions(definitions,{compiled,context:{catalogFacts,
            passageSearch:async()=>({async search() {
                assert.equal(arm,'registered');
                return payload;
            }}),passageQA:async()=>({async answer({question,passages}) {
                assert.equal(question,utterance);
                assert.deepEqual(passages,[passage]);
                const start=passage.text.indexOf('London');
                return {status:'answered',answer:'London',confidence:1,
                    evidence:{passageId:passage.id,start,end:start+6}};
            }})}});
        const premise=arm==='supplied'?[intermediate]:arm==='supplied-wrong-field'?[{...intermediate,field:'occupation'}]:[];
        const outcome=await runAgent({catalogText:compiled.catalogText,invoke,requestText,
            domainContextText:serializeNativeFacts([...seed,...premise],{catalog})});
        if(arm==='registered')intermediate=outcome.facts.find(fact=>fact.concept===concept);
        const expected=arm==='supplied-wrong-field'?[]:arm==='supplied'?[propose.name,verify.name]:
            [retrieval[0].name,propose.name,verify.name];
        if(arm==='supplied-wrong-field') {
            assert.equal(outcome.status,'blocked');
            assert.equal(outcome.calls.some(call=>call.tool===propose.name||call.tool===verify.name),false);
        } else {
            assert.equal(outcome.status,'solved',outcome.cnlText);
            assert.deepEqual(outcome.calls.map(call=>call.tool).filter(name=>name!==attestedCatalogTool.name),expected);
            const observed=readCatalogGoalResult({status:outcome.status,result:outcome});
            assert.equal(observed.value.answer,'London');
            assert.equal(observed.value.citations[0].id,passage.id);
        }
    }
});

test('a typed intermediate can bind only declared tool ports',async()=>{
    const {attestedPassageTools}=await import('./attested-passage.mjs');
    const [retrieve,propose]=attestedPassageTools;
    const [need]=propose.prerequisites;
    for(const parameters of [{field:'undeclared'},{[need.valueRole]:'field'}]) {
        const invalid={...propose,prerequisites:[{...need,parameters}]};
        assert.throws(()=>buildToolCatalog([retrieve,invalid].map(semanticTool)),/Invalid typed prerequisite/);
    }
});
