import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createDialogue} from '../lib/dialogue.mjs';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {compileFailurePresentation} from '../lib/failure-presentation.mjs';
import {loadCatalog} from '../lib/contracts.mjs';
import {createSimulation} from '../lib/simulation.mjs';
import {cognitiveRequest} from '../tools/default/catalog.mjs';
import {field,result} from '../tools/default/reasoning-common.mjs';
import {availabilityRequest,registerAvailabilityTools} from '../examples/availability/register.mjs';
import {parseSop} from '../lib/sop.mjs';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
const catalogText=await read('catalog/tools.sop');
const profile=await read('catalog/failure-presentation.sop');
const requestText='@r semantic-goal.task concept="read" agent=assistant theme="/docs/absent-lantern.txt"';
const stateText='@root simulation.directory path="/"\n@docs simulation.directory path="/docs"\n'+
    '@private simulation.file path="/docs/hidden.txt" text="SECRET ANCHOR" version=1\n';
const contextText='@root semantic-goal.info concept="directory" location="/"\n@docs semantic-goal.info concept="directory" location="/docs"\n';
const strict='@s semantic-goal.preference concept="interpretation" property="mode" theme="strict"\n';
async function readMissing(mode=''){
    const simulation=createSimulation({stateText});
    const before=simulation.snapshot();
    const session=createDialogue({catalogText,contextText:contextText+mode,invoke:simulation.invoke,
        presentEvidence:true,failurePresentationText:profile});
    const response=await session.submit({requestText});
    assert.deepEqual(simulation.snapshot(),before);
    assert.equal(simulation.effects.length,0);
    return response;
}
test('grounded absent-file prerequisite is explained and only tolerant mode invites clarification',async()=>{
    const response=await readMissing();
    const exact=await readMissing(strict);
    assert.equal(response.status,'blocked');
    assert.equal(response.cnlText,'The requested file was not found. Which file path should I use instead?');
    assert.equal(exact.cnlText,'The requested file was not found.');
    assert.equal(response.presentedFailure,true);
    assert.equal(exact.presentedFailure,true);
    assert.equal(response.question,undefined);
    assert.equal(parseSop(response.responseText).wires[0].cnl,response.cnlText);
    assert.doesNotMatch(response.cnlText,/SECRET|lantern|fs_stat/u);
});
test('unaccepted observations and absent prerequisites outside the final dependency do not get a cause',async()=>{
    const {result: observed}=await readMissing();
    const project=compileFailurePresentation(loadCatalog(catalogText),profile);
    assert.ok(project(observed));
    assert.equal(project({...observed,traceText:''}),null);
    assert.equal(project({...observed,observations:[]}),null);
    assert.equal(project({...observed,status:'needs_reconciliation'}),null);
    const wrong=structuredClone(observed);
    for(const event of wrong.assessments.at(-1).search.failure.events)if(event.kind==='exhausted_action')event.pattern.theme='/docs/elsewhere.txt';
    assert.equal(project(wrong),null);
    const contradicted=structuredClone(observed);
    contradicted.history.push({active:true,fact:{concept:'exists',theme:'/docs/absent-lantern.txt',polarity:'positive'}});
    assert.equal(project(contradicted),null);
    assert.equal(project({...observed,history:[]}),null);
});
test('an earlier real copy effect prevents replacement of the execution report',async()=>{
    const simulation=createSimulation({stateText});
    const session=createDialogue({catalogText,contextText:contextText+strict,invoke:simulation.invoke,
        presentEvidence:true,failurePresentationText:profile});
    const response=await session.submit({requestText:requestText+' depends=$copy\n'+
        '@copy semantic-goal.task concept="copy" agent=assistant theme="/docs/hidden.txt" destination="/docs/new.txt"\n'});
    assert.equal(response.status,'blocked');
    assert.equal(response.presentedFailure,undefined);
    assert.equal(simulation.effects.length,1);
    assert.equal(simulation.snapshot().files.find(file=>file.path==='/docs/new.txt')?.text,'SECRET ANCHOR');
});
test('an actual terminal pure observation triggers only its declared public notice',async()=>{
    const catalogText=await read('examples/availability/catalog.sop');
    const failurePresentationText=await read('examples/availability/failure-presentation.sop');
    const {invoke}=await registerAvailabilityTools(loadCatalog(catalogText));
    const session=createDialogue({catalogText,invoke,presentEvidence:true,failurePresentationText});
    const response=await session.submit({requestText:availabilityRequest([{begin:55,finish:90},{begin:96,finish:126}],51)});
    assert.equal(response.status,'tool_stopped');
    assert.equal(response.cnlText,'No continuous availability window is long enough for the requested duration.');
    assert.equal(response.presentedFailure,true);
});
test('a custom verified read with private result text emits a configured public cause only',async()=>{
    const probe={name:'specimen.fetch',family:'test',kind:'read',description:'Fetch one local specimen.',
        inputFields:[field('id','string')],failurePresentation:[{outcome:'not-found',message:'The selected specimen is not in the cabinet.'}],
        run(input){return result({reason:'not-found',private:'PRIVATE Cabinet 9 '+input.id},
            'PRIVATE Cabinet diagnostics.',{status:'not-found',epistemic:'summary'});}};
    const optIn=createThinkingSession({definitions:[probe],presentEvidence:true});
    const legacy=createThinkingSession({definitions:[probe]});
    const request=cognitiveRequest(probe.name,{id:'personal-id'});
    const [old,next]=await Promise.all([legacy.submitText(request),optIn.submitText(request)]);
    assert.equal(next.status,old.status);
    assert.deepEqual(next.observation,old.observation);
    assert.equal(next.presentedFailure,true);
    assert.equal(next.cnlText,'The selected specimen is not in the cabinet.');
    assert.doesNotMatch(next.cnlText,/PRIVATE|personal-id/u);
});
test('generic invalid and unsafe contracts are not interpreted as missing records',async()=>{
    const session=createThinkingSession({presentEvidence:true});
    const response=await session.submitText(cognitiveRequest('history.get-request',{turn:0}));
    assert.equal(response.status,'tool_stopped');
    assert.equal(response.presentedFailure,undefined);
    assert.doesNotMatch(response.cnlText,/not in this conversation/u);
    const catalog=loadCatalog(catalogText);
    assert.throws(()=>compileFailurePresentation(catalog,profile.replace(' absence="exists"','')),
        /unique required negative observation/u);
    assert.throws(()=>compileFailurePresentation(catalog,profile.replace('fs.stat','fs.copy')),/Unsafe/u);
});
