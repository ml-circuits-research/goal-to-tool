import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createDialogue} from '../lib/dialogue.mjs';
import {presentGoalEvidence,presentReceiptRows} from '../lib/evidence-presentation.mjs';
import {createSimulation} from '../lib/simulation.mjs';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {cognitiveRequest} from '../tools/default/catalog.mjs';
import {parseSop} from '../lib/sop.mjs';

const read = path => readFile(new URL('../'+path,import.meta.url),'utf8');

test('native read presents only the selected active fact binding and preserves execution', async()=>{
    const catalogText=await read('catalog/tools.sop');
    const requestText='@r semantic-goal.task concept="read" agent=assistant theme="/main.txt"';
    const stateText='@d simulation.directory path="/"\n@f simulation.file path="/main.txt" text="Selected bytes." version=1\n'+
        '@private simulation.file path="/private.txt" text="Do not reveal." version=1';
    const contextText='@root semantic-goal.info concept="directory" location="/"\n'+
        '@irrelevant semantic-goal.info concept="content" property="plaintext-hidden" quantity=1 theme="/private.txt"';
    const sim=createSimulation({stateText});
    const baseline=createDialogue({catalogText,contextText,invoke:sim.invoke});
    const old=await baseline.submit({requestText});
    const candidate=createDialogue({catalogText,contextText,invoke:sim.invoke,presentEvidence:true});
    const next=await candidate.submit({requestText});
    assert.equal(next.cnlText, 'Selected bytes.');
    assert.equal(next.presentedEvidence,true);
    assert.equal(old.presentedEvidence,undefined);
    assert.equal(parseSop(next.responseText).wires[0].cnl,'Selected bytes.');
    assert.equal(next.status,old.status);
    assert.deepEqual(next.result.facts,old.result.facts);
    assert.equal(next.result.steps,old.result.steps);
    assert.equal(sim.effects.length,0);
    assert.doesNotMatch(next.cnlText,/private|Do not reveal/u);
});

test('native projection ignores inactive, wrong, non-root, already requested and ambiguous binding data',()=>{
    const catalog={queryBindings:new Map([['exhibit','text']])};
    const requestText='@g semantic-goal.task concept="show" agent=assistant';
    const want={kind:'want',parent:'g',concept:'exhibit',state:'supported',pattern:{concept:'exhibit',id:'chosen'},support:['a']};
    const facts=[{id:'a',active:true,fact:{concept:'exhibit',id:'chosen',text:'Active quote.'}},
        {id:'b',active:true,fact:{concept:'exhibit',id:'other',text:'Missing permission.'}}];
    const render=(wants,history=facts)=>presentGoalEvidence({catalog,requestText,result:{status:'solved',history,
        assessments:[{objective:{ready:true,trace:wants}}]}});
    assert.equal(render([want,{...want,parent:'p',support:['b']}]),'Active quote.');
    assert.equal(render([{...want,support:['b']}]),'');
    assert.equal(render([{...want,support:['a','b']}]),'');
    assert.equal(render([{...want,pattern:{...want.pattern,text:'Active quote.'}}]),'');
    assert.equal(render([want],[{...facts[0],active:false}]),'');
    assert.equal(render([want],[]),'');
});

test('explicit row presentation hides unrelated rows and nested fields while preserving native observations',async()=>{
    const options={questions:[{id:'requested',text:'Which location?',status:'resolved',answer:'private-answer'},
        {id:'unrequested',text:'Private other question.',status:'open',options:['private-choice']}]};
    const request=cognitiveRequest('question.list',{status:'resolved'});
    const original=createThinkingSession(options);
    const candidate=createThinkingSession({...options,presentEvidence:true});
    const snapshot=candidate.workspace.view();
    const [before,after]=await Promise.all([original.submitText(request),candidate.submitText(request)]);
    assert.deepEqual(after.observation,before.observation);
    assert.equal(after.presentedEvidence,true);
    assert.equal(before.presentedEvidence,undefined);
    assert.match(after.cnlText,/requested.*Which location\?/u);
    assert.doesNotMatch(after.cnlText,/private|unrequested/u);
    assert.doesNotMatch(before.cnlText,/Which location/u);
    assert.equal(parseSop(after.responseText).wires[0].cnl,after.cnlText);
    assert.deepEqual(candidate.workspace.view(),snapshot);
});

test('row presentation enforces completeness, authoritative epistemic status and display limits',()=>{
    const definition={kind:'read',presentation:{rows:'items',fields:[{name:'name'}]}};
    const observation={status:'ok',complete:true,usable:true,epistemic:'observed',summary:'Listed items.',
        value:{items:Array.from({length:12},(_,index)=>({name:'Entry number '+index,private:'concealed'}))}};
    const displayed=presentReceiptRows(observation,definition);
    assert.match(displayed,/Shown: 8 of 12/u);
    assert.doesNotMatch(displayed,/Entry number 8|concealed/u);
    assert.equal(presentReceiptRows({...observation,epistemic:'candidate'},definition),'');
    assert.equal(presentReceiptRows({...observation,complete:false},definition),'');
    assert.equal(presentReceiptRows(observation,{...definition,kind:'write'}),'');
});
