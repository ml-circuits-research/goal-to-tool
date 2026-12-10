import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {prepareReferenceIntents,readReferenceIntentResult,readReferenceIntentStop} from '../agenda-routing/reference.mjs';
import {evidenceTools} from '../evidence-qa/index.mjs';

const policy=await readFile(new URL('../agenda-routing/policy.sop',import.meta.url),'utf8');
const routing=await readFile(new URL('routing.sop',import.meta.url),'utf8');
const registered=prepareReferenceIntents(evidenceTools,policy+'\n'+routing);
const topic={
    text:'What do you know about Cedar',
    sop:'@q semantic-goal.query concept="know" tense=present agent=assistant theme=asked topic="Cedar"',
    syntax:['@w syntax.nominal head="What"\n@c syntax.clause form=interrogative auxiliary="do" verb="know" complement=$w subject=$u\n'+
        '@u syntax.nominal head="you"\n@a syntax.relation marker="about" from=$c to=$n\n@n syntax.nominal head="Cedar"'],
};
const term={
    text:'Do you know what is a GL notebook?',
    sop:'@g semantic-goal.query concept="know" tense=present polarity=asked agent=assistant theme=$q\n'+
        '@q semantic-goal.query concept="notebook" property="GL"',
    syntax:['@a syntax.clause form=interrogative auxiliary="Do" verb="know" subject=$y\n@y syntax.nominal head="you"\n'+
        '@w syntax.nominal head="what"\n@b syntax.clause form=declarative verb="is" complement=$w subject=$n\n'+
        '@n syntax.nominal dependent="a" dependent="GL" head="notebook"\n@r syntax.relation from=$a to=$b'],
};
const passage=(title,text)=>({id:title,title,text,source:'Independent fixture',url:'https://example.org/'+encodeURIComponent(title)});
const tree={...passage('Cedar','A cedar is a tree with fragrant wood.'),
    contributorsUrl:'https://example.org/cedar/authors'};
const community=passage('Cedar (community)','Cedar is a community beside the river.');
const unrelated=passage('Red cedar trees','This title is a distinct article.');
const gloss=passage('Graph Lab','Graph Lab (abbreviated GL) was a method for drawing diagrams.');
const book=passage('Notebook','A notebook has pages for writing notes.');
const ground=(input,extra)=>registered.lowerReferenceRequest(input.sop,{...input,wholeQuestion:true,...extra});

test('grounding distinguishes explicit meaning, syntax-assisted ambiguity and genuinely unrelated speech acts',()=>{
    assert.equal(ground(topic,{allowSyntax:false}).evidence.projection,'semantic');
    const old=prepareReferenceIntents(evidenceTools,policy);
    assert.equal(old.lowerReferenceRequest(topic.sop,{...topic,wholeQuestion:true}),null);
    const swapped={...topic,sop:topic.sop.replace('theme=asked topic="Cedar"','theme="Cedar" topic=asked')};
    assert.equal(ground(swapped,{allowSyntax:false}),null);
    assert.equal(ground(swapped).evidence.projection,'syntax-assisted');
    const alternateSyntax=topic.syntax[0].replace('complement=$w','complement=$n').replace('to=$n','to=$w');
    assert.equal(ground({...swapped,syntax:[alternateSyntax]}).evidence.topic,'Cedar');
    assert.equal(ground({...swapped,text:'About what do you know Cedar?',syntax:[alternateSyntax]}),null);
    assert.equal(ground(term,{allowSyntax:false}),null);
    assert.equal(ground(term).evidence.topic,'GL notebook');
    assert.equal(ground({...term,syntax:[term.syntax[0].replace('head="what"','head="which"')]}),null);
    assert.equal(ground({...term,text:'Do you know a GL notebook?',syntax:[]}),null);
    assert.equal(ground({...topic,text:'What do you know about Cedar or Birch?'}),null);
    assert.equal(ground(topic,{sourceId:'selected-reading'}),null);
});

test('ambiguity exposes source-grounded descriptions and an executable exact-title choice',async()=>{
    const context={passageSearch:async()=>({async search(text){
        assert.ok(['Cedar','Cedar (community)'].includes(text));
        return {passages:[unrelated,tree,community]};
    }})};
    const session=createThinkingSession({...registered,context});
    const stopped=readReferenceIntentStop(await session.submitText(ground(topic).requestText));
    assert.equal(stopped.value.choices.length,2);
    assert.deepEqual(stopped.value.citations.map(row=>row.id),['Cedar','Cedar (community)']);
    assert.equal(stopped.value.citations[0].contributorsUrl,tree.contributorsUrl);
    assert.match(stopped.value.choices[0].label,/fragrant wood/u);
    const choice=stopped.value.choices.find(choice=>choice.terms.includes('community'));
    const result=readReferenceIntentResult(await session.submitText(choice.plan.requestText));
    assert.equal(result.value.citations[0].id,'Cedar (community)');
    assert.match(result.summary,/beside the river/u);
});

test('a definitive dictionary miss enables only independently sourced component explanations',async()=>{
    const calls=[];
    const session=createThinkingSession({...registered,context:{
        lexicon:async()=>({lookup:()=>[],metadata:{source:'Fixture'}}),
        passageSearch:async()=>({async search(topic){
            calls.push(topic);
            return {passages:topic==='GL'?[gloss]:topic==='notebook'?[book]:[]};
        }})
    }});
    const result=await session.submitText(ground(term).requestText);
    assert.deepEqual(result.result.calls.map(call=>call.handler),[
        'knowledge.lookup-reference-senses','knowledge.lookup-term-explanation']);
    assert.deepEqual(calls,['GL notebook','GL','notebook']);
    const answer=readReferenceIntentResult(result);
    assert.match(answer.summary,/Graph Lab notebook/iu);
    assert.equal(answer.value.disposition,'source-supported-composition');
    assert.equal(answer.epistemic,'summary');
    assert.match(answer.summary,/drawing diagrams/u);
    assert.match(answer.summary,/writing notes/u);
    assert.deepEqual(answer.value.citations.map(c=>c.id),['Graph Lab','Notebook']);
});


test('a sourced component survives an unresolved companion without attributing an exact definition',async()=>{
    const session=createThinkingSession({...registered,context:{
        lexicon:async()=>({lookup:()=>[],metadata:{source:'Fixture'}}),
        passageSearch:async()=>({async search(topic){
            if(topic==='GL')return {passages:[gloss]};
            if(topic==='GX')return {passages:[passage('GX Weekly','GX Weekly is a newspaper.'),
                passage('Green Xylophone','Green Xylophone (not abbreviated GX) describes a painted instrument.')]};
            return {passages:topic==='notebook'?[book]:[]};
        }})
    }});
    const project=(modifier,head)=>{
        const rename=value=>value.replaceAll('GL',modifier).replaceAll('notebook',head);
        return ground({text:rename(term.text),sop:rename(term.sop),syntax:term.syntax.map(rename)});
    };
    const cases=[
        ['GX','notebook',['modifier','whole-term'],'Notebook','writing notes'],
        ['GL','sampler',['head','whole-term'],'Graph Lab','drawing diagrams'],
        ['glossy','notebook',['modifier','whole-term'],'Notebook','writing notes'],
    ];
    for (const [modifier,head,missing,source,quoted] of cases) {
        const response=await session.submitText(project(modifier,head).requestText);
        assert.equal(readReferenceIntentResult(response),null);
        const partial=readReferenceIntentStop(response);
        assert.equal(partial.status,'partial');
        assert.equal(partial.complete,false);
        assert.deepEqual(partial.value.missing,missing);
        assert.deepEqual(partial.value.citations.map(row=>row.id),[source]);
        assert.ok(partial.summary.includes(quoted));
        assert.match(partial.summary,/could not verify/u);
    }
    const negative=await session.submitText(project('GX','sampler').requestText);
    const stopped=readReferenceIntentStop(negative);
    assert.equal(stopped.status,'not-found');
    assert.equal(stopped.value.citations,undefined);
});

test('related titles narrow a miss without silently choosing a new subject',async()=>{
    const pollen=passage('Orchard pollination','Orchard pollination moves pollen between trees.');
    const history=passage('History of the orchard','The history of the orchard begins with records of grafted trees.');
    const decoy=passage('Orchardists Association','The Orchardists Association publishes a newsletter.');
    const context={passageSearch:async()=>({async search(text){
        return {passages:text===pollen.title?[pollen]:[pollen,history,decoy]};
    }})};
    const session=createThinkingSession({...registered,context});
    const plan=ground({...topic,sop:topic.sop.replace('Cedar','Orchard'),text:topic.text.replace('Cedar','Orchard')});
    const stop=readReferenceIntentStop(await session.submitText(plan.requestText));
    assert.equal(stop.value.disposition,'related-choices');
    assert.deepEqual(stop.value.citations.map(row=>row.id),[pollen.id,history.id]);
    assert.match(stop.summary,/related article/u);
    const selection=stop.value.choices[0].plan.requestText;
    const answer=readReferenceIntentResult(await session.submitText(selection));
    assert.equal(answer.value.citations[0].id,pollen.id);
    for (const override of [{selectedTitle:decoy.title,selectedId:decoy.id},{selectedId:'obsolete identity'}]) {
        const stale=cognitiveRequest('answer.topic-overview',{topic:'Orchard',selectedTitle:pollen.title,
            selectedId:pollen.id,related:true,...override});
        assert.equal(readReferenceIntentResult(await session.submitText(stale)),null);
    }
});

test('a singular embedded nominal can corroborate only an exact one-letter pluralization loss',()=>{
    const input={...term,text:'Do you know what is a lens?',
        sop:term.sop.replace('concept="notebook" property="GL"','concept="len" quantity=several'),
        syntax:term.syntax.map(wire=>wire.replace('dependent="GL" head="notebook"','head="lens"'))};
    assert.equal(ground(input,{allowSyntax:false}),null);
    assert.deepEqual(ground(input).evidence.semanticMismatch,{semanticConcept:'len',
        semanticQuantity:'several',surfaceTerm:'lens',surfaceNumber:'singular'});
    assert.equal(ground(input).evidence.topic,'lens');
    assert.equal(ground({...input,sop:input.sop.replace('concept="len"','concept="camera"')}),null);
    assert.equal(ground({...input,text:input.text.replace('a lens','the lens'),
        syntax:input.syntax.map(wire=>wire.replace('dependent="a"','dependent="the"'))}),null);
    assert.equal(ground({...input,sop:input.sop.replace('quantity=several','quantity=all')}),null);
});

test('overview tries an exact dictionary lookup after a bounded article miss',async()=>{
    const words=[];
    const context={passageSearch:async()=>({async search(){return {passages:[unrelated]};}}),
        lexicon:async()=>({metadata:{source:'Fixture lexicon'},lookup(word){
            words.push(word);
            return word==='Catkin'?[{id:'dictionary.catkin',gloss:'A hanging flower cluster.'}]:[];
        }})};
    const session=createThinkingSession({...registered,context});
    const submit=word=>session.submitText(cognitiveRequest('answer.topic-overview',{topic:word}));
    const found=await submit('Catkin');
    assert.deepEqual(found.result.calls.map(call=>call.handler),
        ['knowledge.lookup-topic-overview','knowledge.lookup-topic-senses']);
    assert.match(readReferenceIntentResult(found).summary,/hanging flower cluster/u);
    const miss=await submit('Veldrim');
    assert.match(readReferenceIntentStop(miss).summary,/public article search.*English dictionary entry.*Veldrim/u);
    assert.deepEqual(words,['Catkin','Veldrim']);
});

test('an unrestricted definition can retrieve a verb sense',async()=>{
    const projection=ground({text:'Define disagree.',syntax:[],
        sop:'@q semantic-goal.task concept="define" agent=assistant theme="disagree"'},{allowSyntax:false});
    const session=createThinkingSession({...registered,context:{lexicon:async()=>({
        metadata:{source:'Fixture lexicon'},
        lookup:word=>word==='disagree'?[{id:'disagree.v',pos:'verb',gloss:'Hold a different opinion.'}]:[]
    })}});
    const answer=readReferenceIntentResult(await session.submitText(projection.requestText));
    assert.match(answer.summary,/Hold a different opinion/u);
    assert.equal(answer.value.senses[0].pos,'verb');
});
