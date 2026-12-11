import assert from 'node:assert/strict';
import {access,readFile} from 'node:fs/promises';
import test from 'node:test';
import {projectBranchShape} from '../../lib/branch-shape.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {loadCatalog} from '../../lib/contracts.mjs';
import {makeSemanticToolObservation} from '../../lib/observations.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {antiUnifyWitnesses,compileProofSchemeHint,recognizesWitness,witnessedShape} from './index.mjs';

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

async function execute(family,sample,{missing=false,wrong=false,policy=false,guarded=false,branchHint,decoys=0,budget=4096,
    forbidden=false,costly=false,cycles=false,replacement=false,secondaryRead=false}={}){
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
    if(decoys||replacement)catalogText=catalogText.replaceAll(' cost=1 ', ' cost=0 ');
    const through=(wire,pattern,need,cost)=>`
@${wire} tool.spec name="${wire}" handler="fixture" kind="pure" cost=${cost} retries=0 idempotent=true
@${wire}_source tool.param tool=$${wire} name="source" datatype="string" variable=?source required=true
@${wire}_revision tool.param tool=$${wire} name="revision" datatype="string" variable=?revision required=true
@${wire}_entity tool.param tool=$${wire} name="entity" datatype="string" variable=?entity required=true
@${wire}_code tool.param tool=$${wire} name="code" datatype="string" variable=?code required=true
@${wire}_need tool.need tool=$${wire} order=1 pattern=$${need}
@${wire}_effect tool.provide tool=$${wire} pattern=$${pattern}
@${wire}_ok tool.outcome tool=$${wire} name="ok" action="continue" applied="none"
@${wire}_obs tool.observe outcome=$${wire}_ok pattern=$${pattern} required=true
`;
    if(decoys){
        const observation=(id,concept)=>`
@${id}_fact fact.spec concept="${concept}" mode="receipt"
@${id}_source fact.slot fact=$${id}_fact role="source" datatype="string" required=true
@${id}_revision fact.slot fact=$${id}_fact role="revision" datatype="string" required=true
@${id}_entity fact.slot fact=$${id}_fact role="entity" datatype="string" required=true
@${id}_code fact.slot fact=$${id}_fact role="code" datatype="string" required=true
@${id} kb.pattern concept="${concept}" source=?source revision=?revision entity=?entity code=?code
`;
        catalogText+=observation('noise','unrelated-premise')+(cycles?'':observation('absent','unavailable-evidence'));
        for(let i=0;i<decoys;i++)catalogText+=through('a_decoy_'+i,'p1','noise',0);
        catalogText+=through('noise_tool','noise',cycles?'noise':'absent',0);
    }
    if(costly)catalogText+=through('expensive_alternative','p1','p0',9);
    if(forbidden)catalogText+=through('forbidden_alternative','p1','p0',0)+
        '@deny policy.forbid tool=$forbidden_alternative\n';
    if(replacement||secondaryRead){
        const reader=catalogText.slice(catalogText.indexOf('@t0 tool.spec'),catalogText.indexOf('@t1 tool.spec'));
        if(replacement)catalogText=catalogText.replace(reader,reader.replace('name="not-found" action="stop"','name="not-found" action="continue"'));
        catalogText+='\n'+reader.replaceAll(/(@|\$)([a-zA-Z_]+0(?:_[a-z]+)?)(?= |\n)/gu,
                (match,prefix,id)=>id==='p0'?match:prefix+'z_replacement_'+id)
                .replace(sample.provider+'.step0',sample.provider+'.replacement0');
    }
    const catalog=loadCatalog(catalogText);
    const {source,revision,entity}=sample;
    const requestText=`@task semantic-goal.task concept="obtain" agent=assistant location="${revision}" source="${source}" topic="${entity}"`;
    const rows=new Map(missing?[]:[[entity,sample.code]]);
    const run=await runAgent({catalogText,requestText,readOnly:true,branchHint,limits:{maxSteps:policy?1:16},
        contextText:'@cap semantic-goal.preference concept="planning" property="max-expansions" theme='+budget,
        async invoke(call){
            if(/a_decoy|noise_tool|forbidden_alternative/u.test(call.tool.name))assert.fail('Inapplicable provider invoked');
            const i=call.tool.name==='expensive_alternative'?1:Number(call.tool.name.at(-1));
            const code=i===0?(replacement&&call.tool.name.endsWith('.step0')?undefined:
                wrong?'wrong-value':rows.get(call.args.entity)):call.args.code;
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
        template+'@again proof-schema.slot owner=$n0 role="code" hole=$h0\n',
        template+'@dupport proof-schema.port owner=$n0 direction="input" ordinal=0 hole=$h0\n',
        template.replace('direction="input" ordinal=0','direction="input" ordinal=-1'),
        template.replace('direction="input" ordinal=0','direction="input" ordinal=0 hidden="guard"')
    ]){
        assert.notEqual(invalid,template);
        assert.equal(recognizesWitness(invalid,first.witness),false,invalid);
    }
});

async function executeAliases(sample,{miss=false,foreign=false,renamePorts=false,branchHint}={}){
    const {provider,source,revision,entity,code,shadow}=sample;
    const requestedRevision=foreign?'foreign-revision':revision;
    const readFields={ledger:'source',stamp:'revision',anchor:'entity',attestedOwner:'entity',code:'code',note:'shadow'};
    const resultFields={source:'source',revision:'revision',entity:'entity',code:'code',shadow:'shadow'};
    function definition(id,concept,fields){
        return ['@'+id+' fact.spec concept="'+concept+'" mode="receipt"',
            ...Object.keys(fields).map(role=>'@'+id+'_'+role+' fact.slot fact=$'+id+' role="'+role+'" datatype="string" required=true'),
            '@p'+id+' kb.pattern concept="'+concept+'" '+Object.entries(fields).map(([role,variable])=>role+'=?'+variable).join(' ')
        ].join('\n');
    }
    const aliases=new Map(['source','revision','entity','shadow','code'].map(variable=>[variable,renamePorts?'new_'+variable:variable]));
    function operation(index,kind,output,need){
        const variables=['source','revision','entity','shadow',...(!output?['code']:[])];
        return `@t${index} tool.spec name="${provider}.read${index}" handler="fixture" kind="${kind}" cost=1 retries=0 idempotent=true
${variables.map(variable=>'@p'+index+'_'+variable+' tool.param tool=$t'+index+' name="'+aliases.get(variable)+'" datatype="string" variable=?'+variable+' required=true').join('\n')}
${output?'@value tool.output tool=$t'+index+' name="'+aliases.get('code')+'" variable=?code datatype="string"':''}
${need?'@needs tool.need tool=$t'+index+' order=1 pattern=$praw':''}
@provides${index} tool.provide tool=$t${index} pattern=$p${output?'raw':'end'}
@ok${index} tool.outcome tool=$t${index} name="ok" action="continue" applied="none"
@observe${index} tool.observe outcome=$ok${index} pattern=$p${output?'raw':'end'} required=true
@miss${index} tool.outcome tool=$t${index} name="not-found" action="stop" applied="none"
`;
    }
    const catalogText=[definition('raw','aliased-reading',readFields),definition('end','aliased-answer',resultFields),
        operation(0,'read',true,false),operation(1,'pure',false,true),`
@intent goal.intent concept="obtain"
@wantp kb.pattern concept="aliased-answer" source=?source revision=?location entity=?topic shadow=?condition
@want goal.want intent=$intent order=1 pattern=$wantp`].join('\n');
    const requestText=`@task semantic-goal.task concept="obtain" agent=assistant location="${requestedRevision}" source="${source}" condition="${shadow}" topic="${entity}"`;
    const rows=new Map(miss?[]:[[JSON.stringify([source,revision,entity]),code]]);
    const catalog=loadCatalog(catalogText);
    const run=await runAgent({catalogText,requestText,readOnly:true,branchHint,
        async invoke(call){
            const args=Object.fromEntries([...aliases].map(([variable,port])=>[variable,call.args[port]]));
            const isRead=call.tool.kind==='read';
            if(isRead)args.code=rows.get(JSON.stringify([args.source,args.revision,args.entity]));
            const fields=isRead?readFields:resultFields;
            const fact=args.code===undefined?null:{concept:isRead?'aliased-reading':'aliased-answer',
                ...Object.fromEntries(Object.entries(fields).map(([role,variable])=>[role,args[variable]]))};
            return makeSemanticToolObservation({operation:call.operation,tool:call.tool.name,
                outcome:fact?'ok':'not-found',facts:fact?[fact]:[],catalog});
        }
    });
    const verify=summary=>{
        const answers=summary.facts.filter(fact=>fact.concept==='aliased-answer');
        const expected=rows.get(JSON.stringify([source,requestedRevision,entity]));
        const [result]=answers;
        return expected!==undefined&&answers.length===1&&result.source===source&&result.revision===requestedRevision&&
            result.entity===entity&&result.code===expected&&result.shadow===shadow;
    };
    return {run,witness:witnessedShape(run,catalog,verify),catalog,verify};
}

test('checked contracts link renamed roles and preserve coincident independent inputs',async()=>{
    const first=sample('cross-role',1),next=sample('cross-role',2);
    const learning=await Promise.all([first,next].map(row=>executeAliases({...row,shadow:row.code})));
    assert.ok(learning.every(row=>row.witness),JSON.stringify(learning.map(row=>[row.run.status,row.run.detail])));
    const template=antiUnifyWitnesses(learning.map(row=>row.witness));
    const {wires}=parseSop(template);
    const hole=(node,role)=>wires.find(row=>row.type==='proof-schema.slot'&&row.owner.$ref===node&&row.role===role).hole.$ref;
    const links=[['entity','anchor'],['entity','attestedOwner'],['revision','stamp'],
        ['source','ledger'],['shadow','note'],['code','code']];
    for(const [parent,child] of links){
        assert.equal(hole('n0',parent),hole('n1',child));
    }
    assert.notEqual(hole('n0','code'),hole('n0','shadow'));
    const audited=await executeAliases({...first,shadow:first.code},{branchHint:{
        name:'coincident-input-observer',score(shape){
            const [node]=shape.nodes;
            const code=node.slots.find(part=>part.role==='code'),shadow=node.slots.find(part=>part.role==='shadow');
            if(code?.grounded&&shadow?.grounded)assert.notEqual(code.binding,shadow.binding);
            return 0;
        }
    }});
    assert.ok(audited.verify(audited.run));
    assert.ok(audited.run.assessments.every(row=>!(row.search?.branchHint?.invalid>0)));
    assert.ok(wires.some(row=>row.type==='proof-schema.port'&&row.hole.$ref===hole('n0','entity')));
    const base=sample('aliased-holdout',3);
    const held={...base,shadow:'independent-shadow'};
    const fresh=await executeAliases(held,{renamePorts:true,branchHint:compileProofSchemeHint([template])});
    assert.ok(fresh.run.assessments.some(row=>row.search?.branchHint?.positive>0));
    assert.ok(fresh.verify(fresh.run));
    assert.ok(recognizesWitness(template,fresh.witness));
    assert.doesNotMatch(template,/cross-role|aliased-holdout|new_entity/u);
    const changed=await executeAliases({...held,code:'new-measurement'},{renamePorts:true});
    assert.ok(changed.verify(changed.run));
    assert.ok(recognizesWitness(template,changed.witness));
    assert.notEqual(changed.run.facts.find(fact=>fact.concept==='aliased-answer').code,
        fresh.run.facts.find(fact=>fact.concept==='aliased-answer').code);
    const unavailableOptions=[{miss:true},{foreign:true}];
    for(const options of unavailableOptions){
        const unavailable=await executeAliases(held,options);
        assert.notEqual(unavailable.run.status,'solved');
        assert.equal(unavailable.witness,null);
    }
    const broken=structuredClone(fresh.witness);
    broken[1].slots.find(slot=>slot.role==='anchor').value='unrelated';
    assert.equal(recognizesWitness(template,broken),false);
    const coincident=structuredClone(fresh.witness);
    coincident[1].slots.find(slot=>slot.role==='anchor').binding=999;
    // Equal values do not compensate for the missing contract link.
    assert.equal(recognizesWitness(template,coincident),false);
    const missingHistoricalSupport=structuredClone(fresh.run);
    const premise=missingHistoricalSupport.history.find(row=>row.fact.concept==='aliased-reading');
    premise.revision=missingHistoricalSupport.beliefRevision+1;
    assert.equal(witnessedShape(missingHistoricalSupport,fresh.catalog,fresh.verify),null);
    const wrongRevision=structuredClone(fresh.witness);
    wrongRevision[1].slots.find(slot=>slot.role==='stamp').value='foreign-revision';
    assert.equal(recognizesWitness(template,wrongRevision),false);
    const report=await readFile(new URL('assessment.sop',import.meta.url),'utf8');
    const {id,type,...assessment}=parseSop(report).wires.find(row=>row.type==='proof-schema.binding-assessment');
    assert.deepEqual(assessment,{training_runs:learning.length,training_families:1,heldout_runs:2,
        heldout_matches:[fresh,changed].filter(row=>recognizesWitness(template,row.witness)).length,
        heldout_source_provider_pairs:1,cross_role_links:links.filter(([parent,child])=>parent!==child).length,
        censored:unavailableOptions.length});
});

function expansionWork(run){
    return run.assessments.reduce((total,row)=>total+(row.search?.expansions??0),0);
}
function outcomeShape(run){
    return {status:run.status,spentCost:run.spentCost,facts:run.facts,plans:run.plans.map(plan=>plan.proof),
        calls:run.calls.map(({tool,args})=>({tool,args})),search:run.assessments
            .filter(row=>row.search).map(({search:{branchHint,...ordinary}})=>ordinary)};
}

test('optional scheme ordering preserves admissibility and improves a frozen bounded decoy search',async t=>{
    const examples=await Promise.all([1,2].map(index=>execute('chain',sample('branch-fit',index))));
    const scheme=antiUnifyWitnesses(examples.map(row=>row.witness));
    const hint=compileProofSchemeHint([scheme]);
    assert.throws(()=>compileProofSchemeHint([scheme+'@bad proof-schema.hole datatype="unknown"\n']),/Invalid proof scheme/);
    const input=sample('branch-held',3), budget=38;
    const measure=async options=>{
        const start=performance.now();
        const result=await execute('chain',input,options);
        return {...result,ms:performance.now()-start};
    };
    const off=await measure({decoys:30,budget});
    const on=await measure({decoys:30,budget,branchHint:hint});
    assert.equal(off.run.status,'budget',off.run.detail);
    assert.equal(on.run.status,'solved',on.run.detail);
    assert.ok(on.verify(on.run));
    assert.ok(on.run.assessments.some(row=>row.search?.branchHint?.positive>0));

    const highOff=await measure({decoys:30,budget:1024,costly:true,forbidden:true});
    const seen=[];
    const audited={name:'isolated-shape-audit',score(shape){
        seen.push(shape);
        assert.ok(Object.isFrozen(shape)&&Object.isFrozen(shape.nodes)&&shape.nodes.every(node=>
            Object.isFrozen(node)&&Object.isFrozen(node.children)&&Object.isFrozen(node.slots)&&
            node.slots.every(Object.isFrozen)&&Object.isFrozen(node.ports)&&node.ports.every(Object.isFrozen)));
        const plain=JSON.stringify(shape);
        assert.doesNotMatch(plain,/branch-held|irrelevant-example|operation_|provider/i);
        return hint.score(shape);
    }};
    const highOn=await measure({decoys:30,budget:1024,costly:true,forbidden:true,branchHint:audited});
    assert.ok(highOff.verify(highOff.run)&&highOn.verify(highOn.run));
    assert.equal(highOff.run.spentCost,highOn.run.spentCost);
    assert.equal(highOn.run.spentCost,0);
    const nonzero={};
    for(const costly of [false,true]){
        const feasibleCosts=costly?[[1,1],[1,1],[1,9],[1,9]]:[[1,1],[1,1]];
        const expectedCost=Math.min(...feasibleCosts.map(chain=>chain.reduce((sum,cost)=>sum+cost,0)));
        const times={off:[],on:[]},expansions={};
        for(let repeat=0;repeat<7;repeat++){
            for(const guided of repeat%2===0?[false,true]:[true,false]){
                const result=await measure({costly,secondaryRead:true,forbidden:true,branchHint:guided?hint:undefined});
                assert.ok(result.verify(result.run),result.run.detail);
                assert.equal(result.run.spentCost,expectedCost);
                const key=guided?'on':'off';
                times[key].push(result.ms);
                expansions[key]=expansionWork(result.run);
            }
        }
        nonzero[costly?'mixed':'equal']={optimalCost:expectedCost,expansions,times};
    }
    const costVeto=await measure({costly:true,secondaryRead:true,branchHint:{name:'favor-costly',
        score:shape=>shape.nodes.some(node=>node.cost===9)?900:0}});
    assert.ok(costVeto.verify(costVeto.run));
    assert.equal(costVeto.run.spentCost,nonzero.mixed.optimalCost);
    assert.ok(expansionWork(highOn.run)<expansionWork(highOff.run));
    assert.ok(seen.length);
    assert.ok(highOn.run.assessments.every(row=>!(row.search?.branchHint?.invalid>0)));
    assert.ok(highOn.run.assessments.some(row=>row.search?.failure?.counts?.forbidden_tool)||
        highOn.run.calls.every(call=>call.tool!=='forbidden_alternative'));

    const highWrong=await measure({decoys:30,budget:1024,costly:true,forbidden:true,
        branchHint:{name:'deliberately-unhelpful',score(shape){
            return shape.nodes.some(node=>node.concept==='unrelated-premise'||node.cost===9)?100:0;
        }}});
    assert.ok(highWrong.verify(highWrong.run));
    assert.equal(highWrong.run.spentCost,highOff.run.spentCost);
    const repeats={off:[],on:[],highOff:[],highOn:[]};
    for(let i=0;i<7;i++){
        for(const key of i%2===0?['off','on','highOff','highOn']:['highOn','highOff','on','off']){
            const high=key.startsWith('high'),guided=key.endsWith('On')||key==='on';
            const result=await measure({decoys:30,budget:high?1024:budget,...(high&&{costly:true,forbidden:true}),
                ...(guided&&{branchHint:hint})});
            if(key!=='off')assert.ok(result.verify(result.run));
            repeats[key].push(result.ms);
        }
    }
    const median=values=>Math.round(values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)]*1000)/1000;
    t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries({off,on,highOff,highOn,highWrong}).map(([key,result])=>
        [key,{status:result.run.status,medianMs:median(repeats[key]??[result.ms]),expansions:expansionWork(result.run),
            maxPerInvocation:Math.max(...result.run.assessments.map(row=>row.search?.expansions??0))}]))));

    t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries(nonzero).map(([key,{times,...result}])=>
        [key,{...result,medianMs:{off:median(times.off),on:median(times.on)}}]))));
    const missing=await execute('chain',input,{missing:true,branchHint:hint});
    assert.equal(missing.verify(missing.run),false);
    const changed=await execute('chain',{...input,code:'new-branch-measurement'},{branchHint:hint});
    assert.ok(changed.verify(changed.run));
    assert.equal(changed.run.facts.find(fact=>fact.concept==='answer').code,'new-branch-measurement');
    const alternate=await execute('chain',input,{replacement:true,branchHint:hint});
    assert.ok(alternate.verify(alternate.run),alternate.run.detail);
    assert.ok(alternate.run.calls.some(call=>call.tool.endsWith('.step0')));
    assert.ok(alternate.run.calls.some(call=>call.tool.endsWith('.replacement0')));

    const unknown=await execute('branch',input,{branchHint:hint});
    assert.ok(unknown.verify(unknown.run));
    assert.equal(unknown.run.assessments.reduce((n,row)=>n+(row.search?.branchHint?.positive??0),0),0);

    const capped=await measure({decoys:515,budget:4096,branchHint:hint});
    assert.ok(capped.verify(capped.run));
    assert.ok(capped.run.assessments.some(row=>row.search?.branchHint?.attempted===512&&row.search.branchHint.capped>0));

    for(const scenario of [{decoys:7,cycles:true},{guarded:true},{decoys:30,budget}]){
        const ordinary=await measure(scenario);
        const unchanged=await measure({...scenario,branchHint:{name:'neutral',score:()=>0}});
        const throwing=await measure({...scenario,branchHint:{name:'throws',score(){throw Error('neutral fallback');}}});
        assert.deepEqual(outcomeShape(unchanged.run),outcomeShape(ordinary.run));
        assert.deepEqual(outcomeShape(throwing.run),outcomeShape(ordinary.run));
        assert.ok(throwing.run.assessments.some(row=>row.search?.branchHint?.invalid>0));
    }
});

test('shared dependency graphs cannot amplify the scorer beyond its total visit budget',()=>{
    function repeatedGraph(size){
        let visits=0;
        const nodes=Array.from({length:size},(_,i)=>({
            get concept(){visits++;return 'dependency';},
            kind:'pure',polarity:'positive',children:i+1<size?[i+1,i+1]:[],slots:[],ports:[]
        }));
        const scheme=nodes.map((_,i)=>'@n'+i+' proof-schema.obligation concept="dependency" polarity="positive" kind="pure"'+
            (i+1<size?' need=$n'+(i+1)+' need=$n'+(i+1):'')).join('\n');
        return {scheme,nodes,visits:()=>visits};
    }
    const small=repeatedGraph(4);
    assert.ok(compileProofSchemeHint([small.scheme]).score(small)>0);
    assert.equal(small.visits(),15);
    const deep=repeatedGraph(24);
    const hint=compileProofSchemeHint([deep.scheme]);
    assert.equal(hint.score(deep),0);
    assert.equal(deep.visits(),512);
    const combined=repeatedGraph(8);
    assert.equal(compileProofSchemeHint(Array(3).fill(combined.scheme)).score(combined),0);
    assert.equal(combined.visits(),512);
    for(const invalid of [
        {nodes:{}},
        {nodes:[{...small.nodes[0],children:[-1]}]},
        {nodes:[{...small.nodes[0],children:Array(33).fill(0)}]},
        {nodes:[{...small.nodes[0],ports:Array(257).fill(null)}]},
        {nodes:[{...small.nodes[0],slots:Array(1)}]}
    ])assert.equal(hint.score(invalid),0);
});


test('projection bounds repeated recursive nodes despite a small branch map',()=>{
    const wanted={concept:'dependency'};
    const leaf={kind:'fact',wanted};
    const tree=new Map([['root',{kind:'tool',tool:{kind:'pure',cost:0},
        instance:{promise:wanted,needs:Array(33).fill(wanted),params:[],outputs:[],locals:[]},
        paths:Array(33).fill('root.0')}],['root.0',leaf]]);
    const branch={tree,pending:[],env:new Map(),lower:0};
    const catalog={facts:new Map(),types:new Map()};
    assert.equal(projectBranchShape(branch,catalog),null);
    tree.get('root').paths.length=1;
    tree.get('root').instance.needs.length=1;
    assert.equal(projectBranchShape(branch,catalog).nodes.length,2);
});
