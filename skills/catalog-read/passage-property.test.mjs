import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {createCatalogFactReader} from './index.mjs';
import {declareFocusedCatalog,namedCatalogTool,readCatalogGoalResult} from './native-focus.mjs';
import {passagePropertyTools} from './passage-property.mjs';

const person='Mina Calder';
const text='Where was Mina Calder born?';
const sop='@g semantic-goal.query concept="bear" tense=past theme=$name location=asked\n'+
    '@name semantic-goal.query name="Mina" name="Calder"';
const wanted='Marlowe, Northern Vale';
const story=(name,relation)=>({id:'article-118',title:name,url:'https://example.org/people/118',
    source:'public reference',sourceRevision:'r1',text:name+' '+relation+' '+wanted+'.'});

test('the same checked property goal chooses a verified stateless alternative after a local catalog miss',async()=>{
    const source=await readFile(new URL('pantheon.sop',import.meta.url),'utf8');
    const goals=await readFile(new URL('native-goals.sop',import.meta.url),'utf8');
    const definitions=[{...namedCatalogTool,cost:1,name:'public.cached'},
        ...passagePropertyTools.map((tool,i)=>({...tool,name:'article.capability-'+i}))].map(semanticTool);
    const compiled=declareFocusedCatalog(buildToolCatalog(definitions));
    const capabilities=declareFocusedCatalog(compiled,goals);
    for(const [passage,expected] of [[story(person,'was born in'),true],
        [story(person,'worked in'),false],[story('Anita Coates','was born in'),false]]) {
        const catalogFacts=createCatalogFactReader({source,open:()=>({lookup:()=>({status:'not-found'})})});
        const pipeline=createThinkingSession({definitions,compiled:capabilities,context:{catalogFacts,
            passageSearch:async()=>({async search(){return {passages:[passage],complete:true};}}),
            passageQA:async()=>({async answer(){
                const start=passage.text.indexOf(wanted);
                return {status:'answered',answer:wanted,evidence:{passageId:passage.id,start,end:start+wanted.length},confidence:1};
            }})}});
        const reply=await pipeline.submitText(catalogFacts.lower(sop,{text,native:true}));
        assert.equal(reply.result.calls[0].tool,'public.cached');
        assert.equal(reply.status==='solved',expected,JSON.stringify({reply:reply.cnlText,calls:reply.result.calls,facts:reply.result.facts.filter(f=>f.concept==="cognition-result")}));
        if(!expected) {
            assert.equal(readCatalogGoalResult(reply),null);
            assert.equal(reply.result.facts.some(fact=>fact.concept==='verified-source-property'),false);
            continue;
        }
        assert.deepEqual(reply.result.calls.map(call=>call.tool),definitions.map(tool=>tool.name));
        const result=readCatalogGoalResult(reply);
        assert.equal(result.value.answer,wanted);
        assert.equal(result.value.citations[0].id,passage.id);
        assert.equal(result.value.citations[0].sourceRevision,'r1');
        const property=reply.result.facts.find(fact=>fact.concept==='verified-source-property');
        assert.equal(property.entity,person);
        assert.equal(property.field,'birthplace');
        assert.equal(property.textValue,wanted);
    }
});

test('an explicit article alias and exact calendar date support a year with original day precision',async()=>{
    const source=await readFile(new URL('pantheon.sop',import.meta.url),'utf8');
    const goals=await readFile(new URL('native-goals.sop',import.meta.url),'utf8');
    const definitions=[namedCatalogTool,...passagePropertyTools].map(semanticTool);
    const compiled=declareFocusedCatalog(buildToolCatalog(definitions),goals);
    const title='Mary Calder';
    const dateQuestion='When was Mina Calder born?';
    const yearQuestion='What year was Mina Calder born?';
    const goal=sop.replace('location=asked','time=asked');
    for (const [statement,date,verified,question=dateQuestion] of [
        [title+', also known as Mina Calder, was a painter. ', '29 February 1904',true],
        [title+', also known as Mina Calder, was a painter. ', '29 February 1904',true,yearQuestion],
        [title+' mentioned Mina Calder. ', '29 February 1904',false],
        [title+', also known as Mina Calder, was a painter. ', '29 February 1905',false],
    ]) {
        const passage={id:'article-118',title,url:'https://example.org/people/118',
            source:'public reference',sourceRevision:'r1',text:statement+title+' was born on '+date+'.'};
        const catalogFacts=createCatalogFactReader({source,open:()=>({lookup:()=>({status:'not-found'})})});
        const pipeline=createThinkingSession({definitions,compiled,context:{catalogFacts,
            passageSearch:async()=>({async search(){return {passages:[passage],complete:true};}}),
            passageQA:async()=>({async answer(){
                const start=passage.text.indexOf(date);
                return {status:'answered',answer:date,confidence:1,
                    evidence:{passageId:passage.id,start,end:start+date.length}};
            }})}});
        const reply=await pipeline.submitText(catalogFacts.lower(goal,{text:question,native:true}));
        const property=reply.result.facts.find(fact=>fact.concept==='verified-source-property');
        assert.equal(reply.status==='solved',verified,reply.cnlText);
        assert.equal(Boolean(property),verified);
        if(!verified)continue;
        assert.equal(property.numericValue,1904);
        assert.equal(property.entity,person);
        assert.equal(property.selector.$data.precision,'day');
        assert.equal(property.selector.$data.identity.kind,'explicit-alias');
        assert.equal(property.selector.$data.identity.quote,title+', also known as Mina Calder');
        const receipt=readCatalogGoalResult(reply);
        assert.equal(receipt.value.answer,date);
        assert.equal(receipt.summary,question===yearQuestion?'1904':date);
        const cited=receipt.value.citations[0];
        assert.equal(cited.text.slice(cited.start,cited.end),date);
    }
});
