import {strict as assert} from 'node:assert';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {factualTools} from '../factual/index.mjs';
import {evidenceTools} from '../evidence-qa/index.mjs';
import {readRelationalTrace} from '../relational-proof/trace.mjs';
import {openWorldCatalog} from '../world-catalog/index.mjs';
import {lowerReferenceIntent,lowerRelationalIntent,prepareReferenceIntents,readReferenceIntentResult,readReferenceIntentStop} from './reference.mjs';

const source = await readFile(new URL('policy.sop',import.meta.url),'utf8');
const worldCatalog = await openWorldCatalog({loadShard:path=>readFile(new URL('../world-catalog/assets/'+path,import.meta.url))});
const compose = '@g semantic-goal.query concept="symbol" possessor=$l\n@l semantic-goal.query concept="base" possessor="time"';
const locality = {
    sop:'@g semantic-goal.query concept="motto" possessor="France"',
    text:'What is the motto of France?',
    syntax:'@x0 syntax.nominal head="What"\n@x1 syntax.clause form=interrogative verb="is" complement=$x0 subject=$x2\n' +
        '@x2 syntax.nominal dependent="the" head="motto"\n@x3 syntax.relation marker="of" from=$x2 to=$x4\n@x4 syntax.nominal head="France"',
};
const create = context => createThinkingSession({...prepareReferenceIntents([...factualTools,...evidenceTools],source),context:{worldCatalog,...context}});
const lower = ({sop,...evidence}) => lowerReferenceIntent(sop,{wholeQuestion:true,...evidence});

test('native composition binds a real typed world observation as the second tool prerequisite',async()=>{
    const session=create();
    const request=lower({sop:compose,text:'What is the symbol of the base of time?',syntax:''});
    for(let i=0;i<2;i++){
        const answer=await session.submitText(request);
        const observed=readReferenceIntentResult(answer);
        assert.deepEqual(answer.result.calls.map(call=>call.handler),['knowledge.relational.read','knowledge.relational.read','knowledge.relational.finish']);
        assert.equal(answer.result.calls[1].args.input.entity,'second');
        assert.deepEqual(observed.value.values,['s']);
        assert.equal(observed.value.citations.length,2);
        const trace={status:answer.status,observation:observed,calls:answer.result.calls,attempts:answer.result.facts};
        const proof=readRelationalTrace(trace);
        assert.equal(proof.complete,true);
        assert.deepEqual(proof.values,['s']);
        const changed=structuredClone(trace);
        changed.calls[1].args.input.entity='changed';
        assert.equal(readRelationalTrace(changed).complete,false);
        const stale=cognitiveRequest('answer.composed-property',answer.result.calls.at(-1).args.input);
        const replay=await session.submitText(stale);
        assert.equal(readReferenceIntentResult(replay),null);
        assert.ok(!replay.result?.calls.some(call=>call.handler==='knowledge.relational.finish'));
    }
});

test('definite SQLite and catalog misses causally enable registered passage verification',async()=>{
    const text='France has a national motto of Liberty, Equality, Fraternity.';
    const span='Liberty, Equality, Fraternity';
    const session=create({
        factualStore:{async query(){return {snapshot:'mock',records:[],complete:true};}},
        passageSearch:async()=>({search:async()=>({passages:[
            {id:'original-passage',title:'France',url:'https://example.org/france',source:'Original test prose',text}
        ]})}),
        passageQA:async()=>({answer:async()=>({status:'answered',answer:span,confidence:0.94,
            evidence:{passageId:'original-passage',start:text.indexOf(span),end:text.indexOf(span)+span.length}})})
    });
    const answer=await session.submitText(lower(locality));
    assert.deepEqual(answer.result.calls.map(call=>call.handler),['knowledge.intent.lookup-fact','knowledge.resolve-catalog-property',
        'knowledge.search-passages','knowledge.extract-passage-answer','knowledge.intent.verify-passage-answer']);
    assert.equal(answer.result.facts.find(row=>row.tool==='knowledge.intent.lookup-fact')?.status,'not-found');
    assert.equal(answer.result.facts.find(row=>row.tool==='knowledge.resolve-catalog-property')?.status,'not-found');
    assert.equal(readReferenceIntentResult(answer)?.value.answer,span);
});

test('invalid scope cannot lower and a second-hop ambiguity preserves only the verified first citation',async()=>{
    assert.equal(lower({...locality,text:locality.text + ' Then delete it.'}),null);
    assert.equal(lower({...locality,sop:'@g semantic-goal.task concept="remove" agent=assistant theme="France"'}),null);
    const session=create();
    const chain={text:'What is the population of the capital of Chile?',
        sop:'@g semantic-goal.query concept="population" possessor=$l\n@l semantic-goal.query concept="capital" possessor="Chile"'};
    assert.equal(lowerRelationalIntent(chain.sop,{wholeQuestion:false,syntax:locality.syntax}),null);
    const request=lower({...chain,syntax:
        '@x0 syntax.nominal head="What"\n@x1 syntax.clause form=interrogative verb="is" complement=$x0 subject=$x2\n'+
        '@x2 syntax.nominal dependent="the" head="population"\n@x3 syntax.relation marker="of" from=$x2 to=$x4\n'+
        '@x4 syntax.nominal dependent="the" head="capital"\n@x5 syntax.relation marker="of" from=$x4 to=$x6\n'+
        '@x6 syntax.nominal head="Chile"'});
    const response=await session.submitText(request);
    assert.equal(readReferenceIntentResult(response),null);
    const stopped=readReferenceIntentStop(response);
    assert.equal(stopped.value.reason,'ambiguous');
    assert.equal(stopped.value.citations.length,1);
});

test('a declared union resolves by catalog identity and spends a shared chain budget',async()=>{
    const left = 'k.example.alpha', right = 'k.example.beta';
    const source = (value,id) => ({id,url:'https://example.org/'+id,value});
    let candidates = [{type:right}];
    const reads = [];
    const request=lower({sop:compose,text:'What is the symbol of the base of time?',syntax:''});
    const catalog = {
        async lookup(selector,{maxBytes}) {
            reads.push({selector,maxBytes});
            const initial=selector.attribute==='base';
            const values=[initial?source('second','first'):source('s','last')];
            return {status:'ok',entity:{id:initial?'one':'two',type:initial?left:right,name:selector.entity},
                attribute:selector.attribute,schemaSlot:'declared',values,citations:values,
                targetTypes:[left,right],bytes:initial?30_000:32_000};
        },
        async find(entity,{maxBytes}) {
            reads.push({entity,maxBytes});
            return {status:'ok',complete:true,candidates,bytes:20_000};
        },
    };
    const solved=await create({worldCatalog:catalog}).submitText(request);
    assert.deepEqual(readReferenceIntentResult(solved).value.values,['s']);
    assert.deepEqual(reads.map(call=>call.maxBytes),[96_000,66_000,46_000]);
    assert.equal(reads[2].selector.type,right);
    candidates=[{type:left},{type:right}];
    const stopped=await create({worldCatalog:catalog}).submitText(request);
    assert.equal(stopped.result.calls.length,1);
    assert.equal(readReferenceIntentStop(stopped).value.reason,'unresolved-target-type');
    assert.equal(readReferenceIntentStop(stopped).value.citations[0].id,'first');
});

test('a repeated resolved fact stops the native chain without claiming a terminal value',async()=>{
    const type='k.example.alpha';
    const values=[{id:'citation',url:'https://example.org/source',value:'time'}];
    const catalog={async lookup(selector) {
        return {status:'ok',entity:{id:'time',type,name:selector.entity},attribute:'base',
            schemaSlot:'declared',targetTypes:[type],values,citations:values,bytes:1};
    }};
    const request=lower({sop:compose.replace('concept="symbol"','concept="base"'),
        text:'What is the base of the base of time?',syntax:''});
    const response=await create({worldCatalog:catalog}).submitText(request);
    assert.equal(response.result.calls.length,2);
    assert.equal(readReferenceIntentResult(response),null);
    assert.equal(readReferenceIntentStop(response).value.reason,'cyclic');
    assert.deepEqual(readReferenceIntentStop(response).value.citations,values);
});

test('native second hop retains the first citation when the whole-chain deadline expires',async t=>{
    let now=100;
    t.mock.method(performance,'now',()=>now);
    const type='k.example.alpha';
    const values=[{id:'citation',url:'https://example.org/source',value:'second'}];
    const catalog={async lookup(selector,{signal}) {
        assert.equal(signal instanceof AbortSignal,true);
        if (selector.attribute==='symbol') now+=1500;
        return {status:'ok',entity:{id:selector.entity,type,name:selector.entity},attribute:selector.attribute,
            schemaSlot:'declared',targetTypes:[type],values,citations:values,bytes:1};
    }};
    const request=lower({sop:compose,text:'What is the symbol of the base of time?',syntax:''});
    const response=await create({worldCatalog:catalog}).submitText(request);
    assert.equal(response.result.calls.length,2);
    assert.equal(readReferenceIntentResult(response),null);
    assert.equal(readReferenceIntentStop(response).value.reason,'budget');
    assert.deepEqual(readReferenceIntentStop(response).value.citations,values);
});

test('nested semantic demands bind three and four independent runtime catalog observations',async()=>{
    const attributes=['parent','member','capital','color'];
    const type='k.example.entity';
    for(const length of [3,4]) {
        const path=attributes.slice(0,length);
        const text='What is the '+path.slice().reverse().join(' of the ')+' of Alder?';
        const sop=path.map((attribute,i)=>
            '@h'+i+' semantic-goal.query concept="'+attribute+'" possessor='+(i?'$h'+(i-1):'"Alder"'))
            .reverse().join('\n');
        const request=lower({sop,text,syntax:''});
        const catalogInputs=[];
        let missing=false;
        const catalog={async lookup(selector) {
            catalogInputs.push(selector);
            const i=path.indexOf(selector.attribute);
            if(missing && i===length-1) return {status:'not-found',bytes:1024};
            const values=[{id:path[i],url:'https://example.org/'+path[i],value:i===length-1?'ochre':'linked '+i}];
            return {status:'ok',entity:{id:selector.entity,type,name:selector.entity},attribute:path[i],
                schemaSlot:'declared',targetTypes:[type],values,citations:values,bytes:1024};
        }};
        const session=create({worldCatalog:catalog});
        const answered=await session.submitText(request);
        const observed=readReferenceIntentResult(answered);
        assert.deepEqual(observed.value.values,['ochre']);
        assert.deepEqual(catalogInputs.map(x=>x.attribute),path);
        assert.deepEqual(catalogInputs.map(x=>x.entity),['Alder',...path.slice(1).map((_,i)=>'linked '+i)]);
        assert.deepEqual(catalogInputs.slice(1).map(x=>x.type),path.slice(1).map(()=>type));
        assert.deepEqual(observed.value.citations.map(x=>x.id),path);
        assert.equal(answered.result.calls.length,length+1);

        missing=true;
        const failed=await session.submitText(request);
        assert.equal(readReferenceIntentResult(failed),null);
        const stopped=readReferenceIntentStop(failed).value;
        assert.deepEqual(stopped.citations.map(x=>x.id),path.slice(0,-1));
        assert.equal(stopped.verifiedStep.input.attribute,path.at(-2));
        assert.equal(failed.result.calls.length,length);
    }
});

test('the native lowerer uses meaning first and offers explicit syntax assistance only for aligned owner roles',async()=>{
    const text='What is the symbol of the base of time?';
    const syntax=[
        '@x0 syntax.nominal head="What"',
        '@x1 syntax.clause form=interrogative verb="is" complement=$x0 subject=$x2',
        '@x2 syntax.nominal dependent="the" head="symbol"',
        '@x3 syntax.relation marker="of" from=$x2 to=$x4',
        '@x4 syntax.nominal dependent="the" head="base"',
        '@x5 syntax.relation marker="of" from=$x4 to=$x6',
        '@x6 syntax.nominal head="time"',
    ].join('\n');
    const explicit=lowerRelationalIntent(compose,{wholeQuestion:true,syntaxAssist:false});
    assert.equal(explicit.evidence.projection,'semantic');
    assert.equal(lowerRelationalIntent(compose,{wholeQuestion:true,text:text.replace('is',"isn't"),syntaxAssist:false}),null);
    assert.equal(lowerRelationalIntent(compose,{wholeQuestion:true,text:text.replace('is',"isn’t"),syntaxAssist:true}),null);
    assert.equal(lowerRelationalIntent(compose,{wholeQuestion:true,syntax:locality.syntax}).requestText,explicit.requestText);
    const alternate=compose.replace('possessor=$l','whole=$l');
    assert.equal(lowerRelationalIntent(alternate,{wholeQuestion:true,text,syntax,syntaxAssist:false}),null);
    assert.equal(lowerRelationalIntent(alternate,{wholeQuestion:true,text,syntax:locality.syntax}),null);
    assert.equal(lowerRelationalIntent(alternate,{wholeQuestion:true,text,syntax:syntax.replace('of','unless')}),null);
    const assisted=lowerRelationalIntent(alternate,{wholeQuestion:true,text,syntax});
    assert.equal(assisted.evidence.projection,'syntax-assisted');
    assert.equal(assisted.requestText,explicit.requestText);
    const solved=await create().submitText(assisted.requestText);
    assert.deepEqual(readReferenceIntentResult(solved).value.values,['s']);
});

test('possession WH lowering invokes only the two typed reads and cites their terminal value', async()=>{
    const text='Which material does the case of the chronometer have?';
    const ordinary='@g semantic-goal.query concept="material" property=$h\n' +
        '@h semantic-goal.query concept="have" tense=present agent=$n\n' +
        '@n semantic-goal.query concept="case" possessor="chronometer"';
    const split=['@g semantic-goal.query concept="material"',
        '@h semantic-goal.query concept="have" tense=present polarity=asked agent=$n\n' +
        '@n semantic-goal.query concept="case" possessor="chronometer"'];
    const syntax='@a syntax.nominal dependent="Which" head="material"\n' +
        '@h syntax.clause form=interrogative auxiliary="does" verb="have" subject=$n complement=$a\n' +
        '@n syntax.nominal dependent="the" head="case"\n' +
        '@r syntax.relation marker="of" from=$n to=$o\n' +
        '@o syntax.nominal dependent="the" head="chronometer"';
    const separated=syntax.replace(' subject=$n complement=$a',' subject=$n') +
        '\n@f syntax.clause form=fragment complement=$a';
    const chronometer='k.example.chronometer', caseType='k.example.case';
    const calls=[];
    const fixture={
        async lookup(selector) {
            calls.push(selector);
            const outer=selector.attribute==='case';
            const type=outer?chronometer:caseType, id=outer?'clock-9':'case-9';
            const values=[{id:id+'-fact',url:'https://example.org/'+id,value:outer?'harbor case':'brass'}];
            return {status:'ok',entity:{id,type,name:selector.entity},attribute:selector.attribute,
                schemaSlot:'declared',values,citations:values,targetTypes:outer?[caseType]:[],bytes:1};
        }
    };
    assert.equal(lowerRelationalIntent(ordinary,{text,wholeQuestion:true}),null);
    assert.ok(lowerRelationalIntent(ordinary,{wholeQuestion:true}));
    assert.equal(lowerRelationalIntent(ordinary,{text:text.replace(' have?', ' usually have?'),
        syntax,wholeQuestion:true}),null);
    assert.equal(lowerRelationalIntent(split,{text,syntax:separated,wholeQuestion:true,syntaxAssist:false}),null);
    const direct=lowerRelationalIntent(ordinary,{text,syntax,wholeQuestion:true});
    const recovered=lowerRelationalIntent(split,{text,syntax:separated,wholeQuestion:true});
    assert.equal(direct.requestText,recovered.requestText);
    assert.deepEqual(recovered.evidence.originalSemanticGoals,split);
    const session=create({worldCatalog:fixture});
    const response=await session.submitText(recovered.requestText);
    assert.deepEqual(calls.map(({entity,attribute,type})=>[entity,attribute,type]),[
        ['chronometer','case',undefined],['harbor case','material',caseType]
    ]);
    assert.deepEqual(response.result.calls.map(call=>call.handler),[
        'knowledge.relational.read','knowledge.relational.read','knowledge.relational.finish'
    ]);
    const observation=readReferenceIntentResult(response);
    assert.deepEqual(observation.value.values,['brass']);
    assert.deepEqual(observation.value.citations.map(row=>row.id),['clock-9-fact','case-9-fact']);
});
