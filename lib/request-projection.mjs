/** Bind a configured semantic projection to a single native catalogue. */
import {instantiatePreparedCatalog,prepareCatalog} from './contracts.mjs';
import {compileControls} from './controls.mjs';
import {checkSemanticGoal} from './semantic-goal.mjs';
import {parseSop} from './sop.mjs';
import {emitSemantic} from './values.mjs';
import {isRef,stableKey} from './terms.mjs';

const types=new Set(['kb.pattern','rule.spec','rule.when','rule.then','goal.intent','goal.want']);
const many=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const id=value=>value?.$ref;
const fail=message=>{throw Error(message);};

function separateControls(original){
    const checked=checkSemanticGoal(original);
    if(!checked.ok)return null;
    const wires=parseSop(original).wires;
    const byId=new Map(wires.map(wire=>[id(wire.id),wire]));
    const root=byId.get(checked.root);
    const selected=new Set();
    function include(wire){
        if(selected.has(id(wire.id)))return;
        selected.add(id(wire.id));
        for(const [key,value] of Object.entries(wire)){
            if(key==='id')continue;
            for(const term of many(value))if(isRef(term)){
                const child=byId.get(id(term));
                if(!child||key==='topic'||child.type!=='semantic-goal.info'||
                    !['value-list','value-record','value-item','value-field','value-null','number','text','boolean'].includes(child.concept))
                    fail('Projection cannot relocate a query-scoped control');
                include(child);
            }
        }
    }
    const controls=many(root.given).filter(value=>byId.get(id(value))?.type==='semantic-goal.preference');
    for(const control of controls){
        const wire=byId.get(id(control));
        if(wire.topic!==undefined&&wire.concept!=='tool')
            fail('Projection cannot relocate a query-scoped control');
        include(wire);
    }
    const rest=many(root.given).filter(value=>!selected.has(id(value)));
    if(rest.length)root.given=rest;
    else delete root.given;
    return {meaning:emitSemantic(wires.filter(wire=>!selected.has(id(wire.id))),{sourceText:original}),
        controls:wires.filter(wire=>selected.has(id(wire.id))),links:controls};
}

/** Compile an append-only per-request overlay against an unchanged tool catalog. */
export function validateProjectionOverlay(catalog,catalogExtension){
    if(typeof catalogExtension!=='string'||catalogExtension.length>128000)
        fail('Oversized request-scoped catalog extension');
    const catalogText=catalog.source;
    const baseIds=new Set(parseSop(catalogText).wires.map(wire=>id(wire.id)));
    const readTools=catalog.tools.filter(tool=>['read','pure'].includes(tool.kind)&&!tool.executable);
    const inputHeads=new Set(readTools.flatMap(tool=>tool.needs.map(need=>need.concept)));
    const policyInputs=new Set([...catalog.policies.forbids,...catalog.policies.penalties].flatMap(policy=>
        policy.condition?[policy.condition.concept]:[]));
    for(let changed=true;changed;){
        changed=false;
        for(const rule of catalog.rules)if(policyInputs.has(rule.head.concept))
            for(const need of rule.needs)if(!policyInputs.has(need.concept)){
                policyInputs.add(need.concept);
                changed=true;
            }
    }
    const receiptEffects=new Set(readTools.flatMap(tool=>tool.provides.map(effect=>effect.concept)));
    const extension=parseSop(catalogExtension).wires;
    const ids=new Set(extension.map(wire=>id(wire.id)));
    if(!extension.length||extension.length>512||ids.size!==extension.length||
        extension.some(wire=>!types.has(wire.type)||baseIds.has(id(wire.id))||
        Object.entries(wire).some(([key,value])=>key!=='id'&&isRef(value)&&!ids.has(id(value)))))
        fail('Invalid request-scoped catalog extension');
    const intents=extension.filter(wire=>wire.type==='goal.intent');
    if(intents.length!==1||catalog.intents.has(intents[0].concept))fail('Expected one fresh projected intent');
    const projectedText=catalogText+'\n'+catalogExtension;
    const prepared=prepareCatalog(projectedText),active=instantiatePreparedCatalog(prepared,projectedText);
    for(const rule of active.rules.slice(catalog.rules.length))
        if(!inputHeads.has(rule.head.concept)||policyInputs.has(rule.head.concept))
            fail('Projection rule head is outside the permitted dataflow interfaces');
    if(active.intents.get(intents[0].concept).wants.some(want=>
        !['receipt','state'].includes(active.facts.get(want.concept)?.mode)||!receiptEffects.has(want.concept)))
        fail('Projected goal must request a declared read or pure effect');
    return {catalogText:projectedText,catalog:active,preparedCatalog:prepared};
}

const hostPreferences={
    maxSteps:'max-steps',
    maxCost:'max-cost',
    timeBudgetMs:'time-budget'
};

function projectCaps(original,context,hostLimits,executionConstraints){
    const requested=compileControls(original,context);
    const caps={};
    for(const [field,property] of Object.entries(hostPreferences)){
        const host=[hostLimits?.[field],executionConstraints?.[field]].filter(value=>value!=null);
        if(!host.length)continue;
        const current=requested.get('execution.'+property);
        caps[field]=Math.min(...host,...(current===null?[]:[current]));
    }
    return caps;
}

function effectiveTask(goal,separated,caps,original){
    const controls=separated.controls,links=[...separated.links];
    const ids=new Set([id(goal.id),...controls.map(wire=>id(wire.id))]);
    let prefix='projected_execution';
    while([...ids].some(value=>value.startsWith(prefix+'_')))prefix+='x';
    if(controls.some(row=>id(row.id)===id(goal.id)))goal.id={$ref:prefix+'_task'};
    const rows=[goal,...controls];
    if(Object.keys(caps).length){
        for(const [field,value] of Object.entries(caps))
            if(!Object.hasOwn(hostPreferences,field)||!Number.isFinite(value)||value<0||
                field==='maxSteps'&&!Number.isSafeInteger(value)||field==='timeBudgetMs'&&value<1)
                fail('Invalid projected execution cap');
        const attachment={$ref:prefix+'_caps'};
        links.push(attachment);
        rows.push({id:attachment,type:'semantic-goal.attachment',concept:'execution-constraints',
            text:JSON.stringify(caps)});
    }
    if(links.length)goal.given=links;
    // The attachment pins the host's exact cap in the journalled request.
    // Operational preferences and the existing executionLimits enforce it.
    const effective=emitSemantic(rows,{sourceText:original});
    compileControls(effective);
    return effective;
}

function validateConsumed(meaning,consumed){
    const checked=checkSemanticGoal(meaning);
    if(!checked.ok||!Array.isArray(consumed))fail('Projection must account for every semantic slot');
    const slots=new Map(checked.wires.flatMap(wire=>wire.slots.map((slot,index)=>
        [stableKey([wire.id,index]),{wire:wire.id,index,...slot}])));
    for(const record of consumed){
        const key=stableKey([record?.wire,record?.index]);
        if(!slots.has(key)||!sameRecord(record,slots.get(key)))
            fail('Projection contains an unknown, altered or repeated semantic slot');
        slots.delete(key);
    }
    if(slots.size)fail('Projection must account for every semantic slot');
}

export function configureRequestProjection(config,{catalog,sessionId,hostLimits}){
    if(config===undefined)return undefined;
    if(!config||typeof config.id!=='string'||!config.id||config.id.length>240||typeof config.project!=='function'||typeof config.recognizes!=='function')
        fail('A trusted request projector needs a pinned configuration ID and recognition and projection callbacks');
    const {id:projectionId,recognizes,project:propose}=config;
    return function project(original,turn,saved,execution){
        const checked=checkSemanticGoal(original);
        const root=checked.wires.find(wire=>wire.id===checked.root);
        if(!checked.ok||!root||!['semantic-goal.query','semantic-goal.task'].includes(root.type)||
            catalog.intents.has(root.attrs.concept)||catalog.queryBindings.has(root.attrs.concept)||
            root.type==='semantic-goal.query'&&catalog.facts.has(root.attrs.concept)||
            !recognizes(original))
            return null;
        if(saved&&(saved.id!==projectionId||typeof saved.source!=='string'||typeof saved.revision!=='string'))
            fail('Projected turn configuration no longer matches');
        let separated;
        try{separated=separateControls(original);}
        catch(error){if(saved)throw error;return {pending:[{reason:error.message}]};}
        if(!separated)return null;
        const proposal=propose(separated.meaning,{namespace:sessionId+'_turn_'+turn,
            ...(saved&&{scope:{source:saved.source,revision:saved.revision}})});
        if(proposal===undefined||proposal===null)return null;
        if(proposal.status==='pending')return {pending:proposal.pending??[],consumed:proposal.consumed??[]};
        const {scope,requestText,catalogExtension,consumed,pending}=proposal;
        if(proposal.status!=='projected'||![scope?.source,scope?.revision].every(value=>
            typeof value==='string'&&value.length>0&&value.length<=2048)||typeof catalogExtension!=='string'||
            catalogExtension.length>128000||typeof requestText!=='string')
            fail('Invalid trusted request projection');
        if(pending!==undefined&&(!Array.isArray(pending)||pending.length))
            fail('A projected goal cannot have pending semantic roles');
        validateConsumed(separated.meaning,consumed);
        const caps=execution?projectCaps(original,execution.context??'',hostLimits,execution.executionConstraints):saved?.caps??{};
        const record={id:projectionId,source:scope.source,revision:scope.revision,caps};
        if(saved&&!sameRecord(saved,record))fail('Projected turn scope could not be reauthorized');
        const generated=parseSop(requestText).wires,[goal]=generated;
        const intents=goal?.concept;
        if(generated.length!==1||goal.type!=='semantic-goal.task'||!checkSemanticGoal(requestText).ok||
            !intents||catalog.intents.has(goal.concept)||
            Object.keys(goal).some(key=>!['id','type','concept','agent'].includes(key)))
            fail('Projection must generate one new bare declared task');
        const {catalogText:projectedText,catalog:active,preparedCatalog:prepared}=validateProjectionOverlay(catalog,catalogExtension);
        if(!active.intents.has(goal.concept))fail('Effective task must name the projected intent');
        const effective=effectiveTask(goal,separated,caps,original);
        return {record,effective,catalogExtension,catalogText:projectedText,catalog:active,preparedCatalog:prepared,
            consumed,pending:[]};
    };
}
const sameRecord=(left,right)=>stableKey(left)===stableKey(right);
