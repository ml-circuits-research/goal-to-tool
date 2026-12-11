import assert from 'node:assert/strict';
import test from 'node:test';
import {witnessedShape} from './index.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {validateOutcomeFacts} from '../../lib/outcomes.mjs';
import {loadCatalog} from '../../lib/contracts.mjs';
import {makeSemanticToolObservation} from '../../lib/observations.mjs';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
const base=`
@f fact.spec concept="choice" mode="receipt"
@high fact.slot fact=$f role="left" datatype="string" required=true
@low fact.slot fact=$f role="right" datatype="string" required=true
@v fact.slot fact=$f role="reading" datatype="integer" required=true
@a fact.spec concept="attributed" mode="receipt"
@e fact.slot fact=$a role="entity" datatype="string" required=true
@r fact.slot fact=$a role="reading" datatype="integer" required=true
@n kb.pattern concept="choice" left=?a right=?b reading=?v
@pa kb.pattern concept="attributed" entity=?a reading=?v
@pb kb.pattern concept="attributed" entity=?b reading=?v
@tool tool.spec name="source.publish" handler="publish" kind="pure" cost=1 retries=0 idempotent=true
@in1 tool.param tool=$tool name="left" datatype="string" variable=?a required=true
@in2 tool.param tool=$tool name="right" datatype="string" variable=?b required=true
@in3 tool.param tool=$tool name="reading" datatype="integer" variable=?v required=true
@need tool.need tool=$tool order=1 pattern=$n
@ok tool.outcome tool=$tool name="ok" action="continue" applied="none"
@oa tool.observe outcome=$ok pattern=$pa required=true
@ob tool.observe outcome=$ok pattern=$pb required=true
@intent goal.intent concept="attribute"
@g kb.pattern concept="attributed" entity=?topic
@w goal.want intent=$intent order=1 pattern=$g
`;

async function execute({left='A',reverse=false,renamed=false,captureContractProof=true,duplicate=false,invalid=false,single=false}={}){
    const patterns=reverse?['pb','pa']:['pa','pb'];
    let catalogText=base+patterns.map((pattern,index)=>`@p${index} tool.provide tool=$tool pattern=$${pattern}\n`).join('');
    if(single) catalogText=catalogText.replace(/^@oa tool.observe.*\n/m,'')
        .replace(/^@pa kb.pattern.*\n/m,'')
        .replace(/^@p0 tool.provide.*\n/m,'');
    if(renamed) catalogText=catalogText.replaceAll('source.publish','fixture.replacement')
        .replaceAll('$tool','$replacement').replace('@tool tool.spec','@replacement tool.spec')
        .replaceAll('?a','?first').replaceAll('?b','?second');
    if(duplicate) catalogText+='@duplicate tool.observe outcome=$ok pattern=$pb required=true\n';
    const catalog=loadCatalog(catalogText);
    const run=await runAgent({catalogText,captureContractProof,executionId:'attribution_test',
        requestText:'@root semantic-goal.task concept="attribute" agent=assistant topic="B"',
        domainContextText:serializeNativeFacts([{concept:'choice',left,right:'B',reading:7}],{catalog}),
        invoke(call){
            const facts=[...new Set([call.args.left,call.args.right])].map(entity=>
                ({concept:'attributed',entity,reading:call.args.reading}));
            if(invalid) facts.pop();
            return makeSemanticToolObservation({catalog,operation:call.operation,tool:call.tool.name,outcome:'ok',facts});
        }});
    return {run,catalog};
}
const verify=run=>run.history.some(({active,fact})=>active&&fact.concept==='attributed'&&
    fact.entity==='B'&&fact.reading===7&&fact.polarity==='positive');
function checkSelection({run,catalog},ordinal,port){
    assert.equal(run.status,'solved');
    assert.ok(verify(run));
    const {contractProof,children}=run.plans[0].proof;
    assert.equal(contractProof.provide.ordinal,ordinal);
    assert.deepEqual(contractProof.needs.map(need=>need.ordinal),[0]);
    const role=contractProof.provide.slots.find(slot=>slot.role==='entity');
    assert.equal(role.variable,contractProof.ports[port].variable);
    assert.notEqual(role.variable,contractProof.ports[1-port].variable);
    assert.deepEqual(run.observations[0].contractObservation.needs,[children[0].fact]);
    const shape=witnessedShape(run,catalog,verify);
    assert.ok(shape);
    const binding=shape[0].slots.find(slot=>slot.role==='entity').binding;
    assert.equal(binding,shape[0].ports[port].binding);
    assert.notEqual(binding,shape[0].ports[1-port].binding);
}
test('pre-ground selected effect survives swapped declarations and a renamed provider',async()=>{
    const original=await execute();
    const replacement=await execute({reverse:true,renamed:true});
    checkSelection(original,1,1);
    checkSelection(replacement,0,1);
    assert.deepEqual(original.run.observations[0].contractObservation.witness.required,[
        {observeOrdinal:0,factOrdinal:0},{observeOrdinal:1,factOrdinal:1}
    ]);
    const plain=await execute({captureContractProof:false});
    const {contractProof,...proof}=original.run.plans[0].proof;
    assert.deepEqual(plain.run.plans[0].proof,proof);
    assert.deepEqual(plain.run.calls,original.run.calls);
    assert.equal(plain.run.spentCost,original.run.spentCost);
    assert.deepEqual(plain.run.assessments[0].search,original.run.assessments[0].search);
    assert.equal('contractObservation' in plain.run.observations[0],false);
    assert.equal('contractProofCapture' in plain.run,false);
});
test('identical ground facts do not identify the effect or merge independent ports',async()=>{
    const first=await execute({left:'B'});
    const second=await execute({left:'B',reverse:true});
    checkSelection(first,0,0);
    checkSelection(second,0,1);
    assert.deepEqual(first.run.calls,second.run.calls);
    assert.deepEqual(first.run.observations,second.run.observations);
    const {contractProof:firstContract,...firstProof}=first.run.plans[0].proof;
    const {contractProof:secondContract,...secondProof}=second.run.plans[0].proof;
    assert.deepEqual(firstProof,secondProof);
    assert.notDeepEqual(firstContract,secondContract);
});
test('duplicate declaration, corrupted witness and rejected batch cannot become learned bindings',async()=>{
    const ambiguous=await execute({duplicate:true});
    assert.equal(ambiguous.run.status,'solved');
    assert.equal(witnessedShape(ambiguous.run,ambiguous.catalog,verify),null);
    const accepted=await execute();
    accepted.run.observations[0].contractObservation.witness.required[1].factOrdinal=0;
    assert.equal(witnessedShape(accepted.run,accepted.catalog,verify),null);
    const incomplete=await execute({left:'B',single:true});
    assert.ok(witnessedShape(incomplete.run,incomplete.catalog,verify));
    for(const missing of ['proof','receipt','both']){
        const run=structuredClone(incomplete.run);
        if(missing!=='receipt') delete run.plans[0].proof.contractProof;
        if(missing!=='proof') delete run.observations[0].contractObservation;
        assert.equal(witnessedShape(run,incomplete.catalog,verify),null);
    }
    const legacy=await execute({left:'B',single:true,captureContractProof:false});
    assert.ok(witnessedShape(legacy.run,legacy.catalog,verify));
    const rejected=await execute({invalid:true});
    assert.equal(rejected.run.status,'invalid_observation');
    assert.equal('contractObservation' in rejected.run.observations[0],false);
});

test('witness records only the successful DFS branch after required and coverage backtracking',()=>{
    const catalog=loadCatalog(base);
    const output={$var:'reading'};
    const pattern=slots=>({concept:'attributed',polarity:'positive',...slots});
    const facts=[pattern({entity:'A',reading:1}),pattern({entity:'B',reading:2})];
    const tool={outputs:[{variable:'reading',datatype:'integer',scope:'call'}]};
    const on=(slots,required=false)=>({pattern:pattern(slots),required});
    const run=(observe,captureWitness)=>validateOutcomeFacts(facts,tool,{observe,invalidate:[]},
        catalog,new Map(),{captureWitness});
    const mandatory=[on({reading:output},true),on({entity:'B',reading:output},true),on({entity:'A'})];
    const matched=run(mandatory,true);
    assert.deepEqual(matched.witness,{
        required:[{observeOrdinal:0,factOrdinal:1},{observeOrdinal:1,factOrdinal:1}],
        coverage:[{observeOrdinal:2,factOrdinal:0},{observeOrdinal:0,factOrdinal:1}]
    });
    const optional=[on({reading:output}),on({entity:'A'})];
    const covered=run(optional,true);
    assert.equal(covered.bindings.get('reading'),2);
    assert.deepEqual(covered.witness,{
        required:[],coverage:[{observeOrdinal:1,factOrdinal:0},{observeOrdinal:0,factOrdinal:1}]
    });
    for(const observe of [mandatory,optional]){
        const {witness,...result}=run(observe,true);
        assert.deepEqual(run(observe,false),result);
    }
});
