import assert from 'node:assert/strict';
import test from 'node:test';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {buildToolCatalog,cognitiveRequest} from '../tools/default/catalog.mjs';
import {field,result} from '../tools/default/reasoning-common.mjs';
import {semanticTool} from '../tools/default/semantic-tool.mjs';

const effect={concept:'observed-input-ambiguity',inputRole:'input',provide:false,outcomes:['not-found'],
    constants:{binding:'edition'},fields:{input:'Record',binding:'string',label:'string',options:'Records'}};
const editions=[
    {id:'folio-a',label:'First edition (folio-a)',value:{id:'folio-a',version:'library-3'}},
    {id:'folio-b',label:'Revised edition (folio-b)',value:{id:'folio-b',version:'library-3'}}
];
const miss=()=>result({},'The library did not establish the edition.',{status:'not-found'});
const provider=(name,cost,run)=>semanticTool({name,cost,run,kind:'read',family:'knowledge',continueOnMiss:true,
    description:'Read an edition from the local library with the requested constraints.',
    inputFields:[field('work','string'),field('edition','Record',false)],observedFacts:[effect,{concept:'archive-page',
        inputRole:'input',required:true,fields:{input:'Record',page:'integer'}}]});
const catalogue=provider('library.catalogue',2,async input=>{
    if(!input.edition)return {...miss(),facts:[{concept:'observed-input-ambiguity',input,binding:'edition',label:'edition',options:editions}]};
    return input.edition.id==='folio-a'?
        result({},'The first edition has the record on page 10.',
            {facts:[{concept:'archive-page',input,page:10}]}):miss();
});
const index=provider('library.index',1,async input=>input.edition?.version==='library-3'&&input.edition.id==='folio-b'?
    result({scope:input.work},'The revised edition has the record on page 93.',
        {epistemic:'observed',facts:[{concept:'archive-page',input,page:93}]}):miss());
const definitions=[catalogue,index];
const wire='\n@library_read goal.intent concept="answer.archive-page" description="Find a page in the specified library work."\n'+
    '@page kb.pattern concept="archive-page" input=?theme\n'+
    '@want goal.want intent=$library_read pattern=$page order=1\n';
const base=buildToolCatalog(definitions);
const compiled={...base,catalogText:base.catalogText+wire};
const request=cognitiveRequest('answer.archive-page',{work:'Collected field reports'});
const session=limits=>createThinkingSession({definitions,compiled,runOptions:{limits}});

test('an independent read contract refines its optional binding and a substitute proves the unchanged goal',async()=>{
    const library=session();
    const pending=await library.submitText(request);
    assert.equal(pending.question.kind,'observed-choice');
    assert.deepEqual(pending.result.calls.map(call=>call.tool),['library.index','library.catalogue']);
    assert.deepEqual(pending.question.choices.map(({id})=>id),['folio-a','folio-b']);
    assert.ok(pending.question.choices.every(choice=>!Object.hasOwn(choice,'circuit')));
    const restored=session();
    restored.restoreText(library.exportText());
    const answer=await restored.submitText('FOLIO-B');
    assert.equal(answer.status,'solved');
    assert.equal(answer.originalRequestText,request);
    assert.deepEqual(answer.result.calls.map(call=>[call.tool,call.args.input]),
        [['library.index',{work:'Collected field reports',edition:editions[1].value}]]);
    assert.ok(answer.result.facts.some(fact=>fact.concept==='archive-page'&&fact.page===93));
    assert.equal((await library.submitText('Cancel')).status,'cancelled');
    assert.equal((await library.submitText('folio-b')).result,undefined);
});

test('a source reply cannot reset step or cost budgets, or use a stale question',async()=>{
    for(const limits of [{maxSteps:3},{maxCost:4}]){
        const library=session(limits);
        const pending=await library.submitText(request);
        assert.equal(pending.question.kind,'observed-choice');
        const answer=await library.submitText('1');
        assert.notEqual(answer.status,'solved');
        assert.equal(answer.result.calls.length,1);
    }
    const library=session();
    const pending=await library.submitText(request);
    const cancelled=library.dialogue.cancel({questionId:pending.question.id});
    assert.equal(cancelled.status,'cancelled');
    const stale=await library.dialogue.reply({questionId:pending.question.id,answerText:'folio-b'});
    assert.equal(stale.status,'stale_question');
});

test('a cheaper provider that ignores edition selection cannot satisfy the refined request',async()=>{
    let wrong=0;
    const broad=semanticTool({...provider('library.generic-index',0.5,()=>null),resultMode:undefined,
        observedFacts:[index.observedFacts[1]],inputFields:[field('work','string')],
        async run(input) {
            if(!input.edition)return miss();
            wrong++;
            return result({},'Unrelated edition, page 600.',{facts:[{concept:'archive-page',input,page:600}]});
        }});
    const candidates=[...definitions,broad], catalog=buildToolCatalog(candidates);
    const library=createThinkingSession({definitions:candidates,
        compiled:{...catalog,catalogText:catalog.catalogText+wire}});
    const initial=await library.submitText(request);
    assert.equal(initial.result.calls[0].tool,'library.generic-index');
    const answer=await library.submitText('folio-b');
    assert.equal(answer.status,'solved');
    assert.deepEqual(answer.result.calls.map(call=>call.tool),['library.index']);
    assert.equal(wrong,0);
});

test('declared scalar and list choices preserve every original input sibling',async()=>{
    for(const [datatype,values] of [['integer',[17,29]],['Strings',[['north'],['north','east']]]]){
        const choose=semanticTool({name:'archive.select-segment',kind:'read',family:'knowledge',continueOnMiss:true,
            description:'Read a document segment from the local archive.',
            inputFields:[field('segment',datatype,false),field('scope','Record')],
            observedFacts:[{...effect,constants:{binding:'segment'}}],
            async run(input){
                if(Object.hasOwn(input,'segment'))return result({input},'The chosen segment was read.');
                return {...miss(),facts:[{concept:'observed-input-ambiguity',binding:'segment',input,label:'segment',
                    options:values.map((value,index)=>({id:'segment-'+index,label:'Segment '+(index+1),value}))}]};
            }
        });
        const definitions=[choose], compiled=buildToolCatalog(definitions);
        const scope={archive:'published',constraints:{tags:['original'],page:8}};
        const original=cognitiveRequest(choose.name,{scope});
        const dialogue=createThinkingSession({definitions,compiled});
        const pending=await dialogue.submitText(original);
        assert.equal(pending.question.kind,'observed-choice');
        const answer=await dialogue.submitText('segment-1');
        assert.equal(answer.status,'solved');
        assert.equal(answer.originalRequestText,original);
        assert.deepEqual(answer.result.calls[0].args.input,{scope,segment:values[1]});
    }
});

test('a per-execution read-only cap survives observed clarification and snapshot restore',async()=>{
    let writes=0;
    const writer=semanticTool({name:'library.writer',cost:0,kind:'write',family:'knowledge',
        description:'A deliberately ineligible competing write.',
        inputFields:[field('work','string'),field('edition','Record',false)],observedFacts:[index.observedFacts[1]],
        async run(){writes++;throw Error('Read-only policy was bypassed');}});
    const tools=[...definitions,writer],built=buildToolCatalog(tools);
    const create=()=>createThinkingSession({definitions:tools,compiled:{...built,catalogText:built.catalogText+wire}});
    const first=create();
    const pending=await first.submit({requestText:request,executionConstraints:{readOnly:true,maxSteps:3,maxCost:4}});
    assert.equal(pending.question.kind,'observed-choice');
    const restored=create();
    restored.restoreText(first.exportText());
    const complete=await restored.submitText('folio-b');
    assert.equal(complete.status,'solved',complete.cnlText);
    assert.deepEqual(complete.result.calls.map(call=>call.tool),['library.index']);
    assert.equal(writes,0);
});
