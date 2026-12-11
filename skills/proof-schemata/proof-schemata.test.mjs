import assert from 'node:assert/strict';
import {access,readFile} from 'node:fs/promises';
import test from 'node:test';
import {runAgent} from '../../lib/engine.mjs';
import {loadCatalog} from '../../lib/contracts.mjs';
import {makeSemanticToolObservation} from '../../lib/observations.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {antiUnifyWitnesses,recognizesWitness,witnessedShape} from './index.mjs';

const families={
    chain:['resolved','answer'],
    extended:['resolved','verified','answer'],
    branch:['resolved','verified','tallied','answer']
};

function familyCatalog(family,revision){
    const concepts=families[family];
    const spec=(concept,index)=>`
@s${index} fact.spec concept="${concept}" mode="receipt"
@s${index}_source fact.slot fact=$s${index} role="source" datatype="string" required=true
@s${index}_revision fact.slot fact=$s${index} role="revision" datatype="string" required=true
@s${index}_entity fact.slot fact=$s${index} role="entity" datatype="string" required=true
@s${index}_code fact.slot fact=$s${index} role="code" datatype="string" required=true
@p${index} kb.pattern concept="${concept}" source=?source revision=?revision entity=?entity code=?code
`;
    const tool=(concept,index)=>{
        const prior=index===0?[]:family==='branch'&&concept==='answer'?[1,2]:family==='branch'&&concept==='tallied'?[0]:[index-1];
        return `
@t${index} tool.spec name="${revision}.step${index}" handler="internal" kind="${index===0?'read':'pure'}" cost=1 retries=0 idempotent=true
@t${index}_source tool.param tool=$t${index} name="source" datatype="string" variable=?source required=true
@t${index}_revision tool.param tool=$t${index} name="revision" datatype="string" variable=?revision required=true
@t${index}_entity tool.param tool=$t${index} name="entity" datatype="string" variable=?entity required=true
@${index===0?'out'+index:'in'+index} ${index===0?'tool.output':'tool.param'} tool=$t${index} name="code" datatype="string" variable=?code${index===0?'':' required=true'}
${prior.map((i,offset)=>'@need'+index+'_'+i+' tool.need tool=$t'+index+' order='+(offset+1)+' pattern=$p'+i).join('\n')}
@provide${index} tool.provide tool=$t${index} pattern=$p${index}
@ok${index} tool.outcome tool=$t${index} name="ok" action="continue" applied="none"
@receipt${index} tool.observe outcome=$ok${index} pattern=$p${index} required=true
@miss${index} tool.outcome tool=$t${index} name="not-found" action="stop" applied="none"
`;
    };
    return concepts.map(spec).join('')+concepts.map(tool).join('')+`
@intent goal.intent concept="obtain"
@root kb.pattern concept="answer" source=?source revision=?location entity=?topic
@want goal.want intent=$intent order=1 pattern=$root`;
}

async function execute(family,sample,{missing=false,wrong=false,policy=false,guarded=false}={}){
    const concepts=families[family];
    let catalogText=familyCatalog(family,sample.provider);
    if(guarded){
        catalogText=catalogText.replace('@need1_0 tool.need tool=$t1 order=1 pattern=$p0',
            '@need1_0 tool.need tool=$t1 order=1 pattern=$gpattern')+`
@gfact fact.spec concept="guarded-reading" mode="derived"
@gsource fact.slot fact=$gfact role="source" datatype="string" required=true
@grevision fact.slot fact=$gfact role="revision" datatype="string" required=true
@gentity fact.slot fact=$gfact role="entity" datatype="string" required=true
@gcode fact.slot fact=$gfact role="code" datatype="string" required=true
@gpattern kb.pattern concept="guarded-reading" source=?source revision=?revision entity=?entity code=?code
@grule rule.spec name="scope-revision-check"
@gwhen rule.when rule=$grule order=1 pattern=$p0
@gguard rule.guard rule=$grule order=1 operator="ne" left=?revision right="blocked"
@gthen rule.then rule=$grule pattern=$gpattern`;
    }
    const catalog=loadCatalog(catalogText);
    const {source,revision,entity}=sample;
    const requestText=`@task semantic-goal.task concept="obtain" agent=assistant location="${revision}" source="${source}" topic="${entity}"`;
    const rows=new Map(missing?[]:[[entity,sample.code]]);
    const run=await runAgent({catalogText,requestText,readOnly:true,limits:{maxSteps:policy?1:16},
        async invoke(call){
            const i=Number(call.tool.name.at(-1));
            const code=i===0?(wrong?'wrong-value':rows.get(call.args.entity)):call.args.code;
            const fact=code===undefined?null:{concept:concepts[i],source:call.args.source,revision:call.args.revision,
                entity:call.args.entity,code};
            return makeSemanticToolObservation({operation:call.operation,tool:call.tool.name,
                outcome:fact?'ok':'not-found',facts:fact?[fact]:[],catalog});
        }
    });
    const verify=result=>{
        const matches=result.facts.filter(fact=>fact.concept==='answer');
        // The finite source map is independent of catalog proof and all receipts.
        return rows.has(entity)&&matches.length===1&&matches[0].source===source&&
            matches[0].revision===revision&&matches[0].entity===entity&&matches[0].code===rows.get(entity);
    };
    return {run,witness:witnessedShape(run,catalog,verify),catalog,verify};
}

const sample=(split,index)=>({provider:split+'-provider'+index,source:split+'-source'+index,
    revision:split+'-revision'+index,entity:split+'-entity'+index,code:split+'-reading'+(index+12)});

test('proved structural schemes transfer across providers and datasets and abstain on uncovered structure',async t=>{
    const trained={},training=[],transferred=[],unseen=[],censored=[],wrong=[];
    const signatures=witnesses=>new Set(witnesses.flatMap(nodes=>nodes.map(node=>JSON.stringify([
        node.kind,node.concept,node.slots.map(({role,datatype})=>[role,datatype]),node.children.map(index=>nodes[index].concept)
    ])))).size;
    const shapes=witnesses=>new Set(witnesses.map(nodes=>JSON.stringify(nodes.map(node=>[
        node.kind,node.concept,node.slots.map(({role,datatype})=>[role,datatype]),node.children
    ])))).size;
    for(const family of ['chain','extended']){
        const witnesses=await Promise.all([0,1,2].map(index=>execute(family,sample('train',index))));
        assert.ok(witnesses.every(row=>row.witness),JSON.stringify(witnesses.map(row=>[row.run.status,row.run.detail])));
        training.push(...witnesses.map(row=>row.witness));
        trained[family]=antiUnifyWitnesses(witnesses.map(row=>row.witness));
        assert.ok(trained[family]);
        assert.doesNotMatch(trained[family],/train-|step[0-9]|internal/u);
    }
    for(const family of ['chain','extended'])for(const index of [5,6,7,8]){
        const example=sample('held',index);
        const outcome=await execute(family,example);
        transferred.push({example,match:recognizesWitness(trained[family],outcome.witness)});
        assert.equal(outcome.run.status,'solved');
        assert.equal(outcome.verify(outcome.run),true);
        assert.equal(recognizesWitness(trained[family],outcome.witness),true);
        assert.equal(recognizesWitness(trained[family==='chain'?'extended':'chain'],outcome.witness),false);
    }
    for(const index of [9,10,11]){
        const holdout=await execute('branch',sample('new-family',index));
        assert.equal(holdout.verify(holdout.run),true);
        assert.ok(holdout.witness);
        assert.equal(holdout.witness.length,4);
        assert.deepEqual(holdout.witness[holdout.witness[0].children[1]].children,[2]);
        const matches=Object.values(trained).some(template=>recognizesWitness(template,holdout.witness));
        assert.equal(matches,false);
        unseen.push({witness:holdout.witness,matches});
    }

    const fixed=sample('held',14);
    const changed=await execute('chain',{...fixed,code:'changed-intermediate'});
    const prior=await execute('chain',fixed);
    assert.equal(recognizesWitness(trained.chain,changed.witness),true);
    assert.equal(recognizesWitness(trained.chain,prior.witness),true);
    assert.notEqual(prior.run.facts.find(row=>row.concept==='answer').code,changed.run.facts.find(row=>row.concept==='answer').code);
    const anomalousRoles=structuredClone(changed.witness);
    anomalousRoles[1].slots.find(row=>row.role==='revision').value='foreign-revision';
    assert.equal(recognizesWitness(trained.chain,anomalousRoles),false);
    for(const options of [{missing:true},{policy:true},{wrong:true}]){
        const rejected=await execute('chain',sample('no-proof',15),options);
        assert.equal(rejected.witness,null);
        if(options.wrong){
            assert.equal(rejected.run.status,'solved');
            assert.equal(rejected.verify(rejected.run),false);
            wrong.push(rejected);
        }else censored.push(rejected);
        assert.equal(recognizesWitness(trained.chain,rejected.witness),false);
    }
    const guarded=await execute('chain',sample('guarded',16),{guarded:true});
    assert.equal(guarded.run.status,'solved');
    assert.ok(guarded.verify(guarded.run));
    assert.equal(guarded.witness,null);
    const stale=structuredClone(changed.run);
    stale.observations.pop();
    assert.equal(witnessedShape(stale,changed.catalog,changed.verify),null);

    const checker=new URL('../../../soplang-nlu/lib/schema.mjs',import.meta.url);
    const installed=await access(checker).then(()=>true,()=>false);
    const report=await readFile(new URL('assessment.sop',import.meta.url),'utf8');
    await t.test('emitted templates and assessment satisfy the closed SOP schema',{skip:!installed},async()=>{
        const upstream=await import(checker);
        const schema=await readFile(new URL('schema.sop',import.meta.url),'utf8');
        assert.deepEqual(upstream.checkSchema(schema),[]);
        const compiled=upstream.loadSchema(schema);
        assert.deepEqual(upstream.checkCircuit(report,compiled),[]);
        for(const template of Object.values(trained))assert.deepEqual(upstream.checkCircuit(template,compiled),[]);
    });
    const [{id,type,...stats}]=parseSop(report).wires;
    assert.deepEqual(stats,{
        training_runs:training.length,training_families:shapes(training),training_signatures:signatures(training),
        training_source_provider_pairs:new Set(training.map(nodes=>nodes[0].slots.find(slot=>slot.role==='source').value)).size,
        same_family_runs:transferred.length,same_family_matches:transferred.filter(row=>row.match).length,
        same_family_source_provider_pairs:new Set(transferred.map(row=>row.example.source)).size,
        heldout_structure_runs:unseen.length,heldout_structure_matches:unseen.filter(row=>row.matches).length,
        observed_families:shapes([...training,...unseen.map(row=>row.witness)]),observed_signatures:signatures([...training,...unseen.map(row=>row.witness)]),
        censored:censored.length,independently_wrong:wrong.length
    });
    for(const template of Object.values(trained)){
        assert.ok(parseSop(template).wires.some(row=>row.type==='proof-schema.hole'));
    }
});

test('recognition rejects unknown conditions and malformed or orphan template wires',async()=>{
    const [first,next]=await Promise.all([1,2].map(i=>execute('chain',sample('closure',i))));
    const template=antiUnifyWitnesses([first.witness,next.witness]);
    assert.ok(recognizesWitness(template,first.witness));
    const [obligation]=template.split('\n');
    for(const invalid of [
        template.replace(obligation,obligation+' unknown_guard="must-hold"'),
        template.replace('kind="pure"','kind="pure" kind="read"'),
        template.replace('owner=$n0','owner=$h0'),
        template.replace('hole=$h0','hole=$missing'),
        template.replace('need=$n1','need=$n0'),
        template.replace('need=$n1','need=$foreign'),
        template+'@unused proof-schema.hole datatype="string"\n',
        template+'@detached proof-schema.obligation concept="itself" polarity="positive" kind="pure"\n',
        template+'@foreign proof-schema.constraint requirement="required"\n',
        template+'@h0 proof-schema.hole datatype="string"\n',
        template+'@again proof-schema.slot owner=$n0 role="code" hole=$h0\n'
    ]){
        assert.notEqual(invalid,template);
        assert.equal(recognizesWitness(invalid,first.witness),false,invalid);
    }
});

test('cross-role aliasing remains outside same-role scheme recognition',async()=>{
    const renameChildRole=nodes=>nodes.map((node,index)=>({
        ...node,slots:node.slots.map(slot=>index===1&&slot.role==='entity'?{...slot,role:'anchor'}:slot)
    }));
    const [first,next,replay]=await Promise.all([1,2,3].map(i=>execute('chain',sample('alias-characterization',i))));
    const examples=[first,next].map(row=>renameChildRole(row.witness));
    const template=antiUnifyWitnesses(examples);
    const renamed=renameChildRole(replay.witness);
    assert.ok(recognizesWitness(template,renamed));
    // Changing the aliased role incorrectly still matches the scheme. A live
    // contract would need independently declared cross-role dataflow to rank it.
    renamed[1].slots.find(slot=>slot.role==='anchor').value='different-anchor';
    assert.ok(recognizesWitness(template,renamed));
});
