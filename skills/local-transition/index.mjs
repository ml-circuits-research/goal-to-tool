import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop,validateWires} from '../../lib/sop.mjs';
import {loadCatalog,prepareCatalog} from '../../lib/contracts.mjs';
import {runAgent} from '../../lib/engine.mjs';
import {makeNativeObservation,serializeNativeFacts} from '../../lib/native-facts.mjs';

const identity=/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u;
const list=value=>value===undefined?[]:[value].flat();
const lower=value=>typeof value==='string'?value.toLowerCase():'';
const exact=(object,keys)=>Boolean(object)&&Object.keys(object).every(key=>['id','type',...keys].includes(key));
const one=(items,predicate)=>{
    const candidates=items.filter(predicate);
    return candidates.length===1?candidates[0]:null;
};
const words=text=>lower(text).match(/[a-z0-9_-]+/gu)??[];
const directionFields=Object.fromEntries(['action','resource','scope','from','to','mutation'].map(name=>[name,{type:'string',required:true}]));
const directionSchema={'local-transition.direction':{open:false,fields:directionFields}};

function directionsFrom(source){
    if(typeof source!=='string'||source.length>4096)throw TypeError('Expected bounded local transition declarations');
    const {wires}=parseSop(source);
    if(!wires.length||wires.length>8||validateWires(wires,directionSchema).length)throw TypeError('Invalid local transition declarations');
    const result=new Map();
    for(const row of wires){
        if([row.action,row.resource,row.scope,row.from,row.to].some(value=>!identity.test(value)||value!==lower(value))||
            row.from===row.to||!/^task\.[a-z]+$/u.test(row.mutation)||result.has(row.action)){
            throw TypeError('Invalid or duplicate local transition direction');
        }
        result.set(row.action,row);
    }
    return result;
}

function semanticAuthority(sop,directions){
    if(typeof sop!=='string'||sop.length>8192)return null;
    const checked=checkSemanticGoal(sop);
    if(!checked.ok)return null;
    const byId=new Map(checked.wires.map(wire=>[wire.id,wire]));
    const root=byId.get(checked.root);
    if(root?.type!=='semantic-goal.task'||root.attrs.agent!=='assistant')return null;
    const direction=directions.get(root.attrs.concept);
    if(!direction||!exact(root.attrs,['concept','agent','theme','location']))return null;
    const target=byId.get(root.attrs.theme?.$ref);
    if(target?.type!=='semantic-goal.query'||!exact(target.attrs,['concept','property','location']))return null;
    const selected=target.attrs.concept===direction.resource?
        one(list(target.attrs.property),value=>value!==direction.scope):target.attrs.concept;
    if(typeof selected!=='string'||!identity.test(selected)||[direction.resource,direction.scope].includes(lower(selected)))return null;
    const properties=list(target.attrs.property);
    const expectedProperty=target.attrs.concept===direction.resource?selected:direction.resource;
    if(!properties.includes(expectedProperty)||properties.some(value=>![direction.scope,expectedProperty].includes(value)))return null;
    const links=[root.attrs.location,target.attrs.location].filter(Boolean);
    const scope=links.length===1?byId.get(links[0]?.$ref):null;
    const compound=properties.includes(direction.scope);
    if(compound?(links.length!==0||checked.wires.length!==2):
        (checked.wires.length!==3||scope?.type!=='semantic-goal.query'||scope.attrs.concept!==direction.scope||!exact(scope.attrs,['concept'])))return null;
    return {direction,target:selected,compound};
}

function originalImperative(text,syntax,meaning){
    if(typeof text!=='string'||text.length>320||!text.trim()||
        !/^[a-zA-Z0-9_ ,.\-\t]+$/u.test(text)||/\..+\S/u.test(text.trim())||
        !Array.isArray(syntax)||syntax.length!==1||typeof syntax[0]!=='string'||syntax[0].length>8192)return false;
    let wires;
    try{wires=parseSop(syntax[0]).wires;}catch{return false;}
    const {direction,target,compound}=meaning;
    const byId=new Map(wires.map(wire=>[wire.id.$ref,wire]));
    const get=ref=>byId.get(ref?.$ref);
    const clause=one(wires,wire=>wire.type==='syntax.clause');
    if(!exact(clause,['form','verb','complement','discourse'])||clause.form!=='imperative'||
        lower(clause.verb)!==direction.action||list(clause.discourse).some(word=>lower(word)!=='please'))return false;
    const object=get(clause.complement);
    if(object?.type!=='syntax.nominal'||!exact(object,['head','dependent']))return false;
    const used=new Set([clause,object]);
    let modifiers=list(object.dependent).map(lower);
    const objectWords=[...modifiers,lower(object.head)];
    if(object.head===direction.resource){
        const nameEdge=one(wires,wire=>wire.type==='syntax.relation'&&wire.marker===undefined&&get(wire.from)===object);
        const label=get(nameEdge?.to);
        if(!exact(nameEdge,['from','to'])||label?.type!=='syntax.nominal'||!exact(label,['head'])||label.head!==target)return false;
        used.add(nameEdge);
        used.add(label);
        modifiers=[...modifiers,direction.resource];
        objectWords.push(lower(label.head));
    }else if(object.head!==target)return false;
    if(modifiers.filter(word=>word===direction.resource).length!==1||
        modifiers.some(word=>!['the',direction.resource,...(compound?[direction.scope]:[])].includes(word)))return false;
    let scopeWords=[];
    if(compound){
        if(modifiers.filter(word=>word===direction.scope).length!==1)return false;
    }else{
        const scope=one(wires,wire=>wire.type==='syntax.relation'&&lower(wire.marker)==='in'&&[clause,object].includes(get(wire.from)));
        const nominal=get(scope?.to);
        if(!exact(scope,['from','to','marker'])||nominal?.type!=='syntax.nominal'||lower(nominal.head)!==direction.scope||
            !exact(nominal,['head','dependent'])||list(nominal.dependent).map(lower).join(' ')!=='this')return false;
        used.add(scope);
        used.add(nominal);
        scopeWords=['in','this',direction.scope];
    }
    if(used.size!==wires.length)return false;
    const command=[...list(clause.discourse).map(lower),direction.action,...objectWords];
    const original=words(text).join(' ');
    const standard=[...command,...scopeWords].join(' ');
    const fronted=[...scopeWords,...command].join(' ');
    return (original===standard||original===fronted)&&text.match(/[a-zA-Z0-9_-]+/gu)?.includes(target);
}

function current(workspace,id){
    const snapshot=workspace.view();
    const task=snapshot.tasks.find(row=>row.id===id);
    return task?{resourceId:id,status:task.status,version:task.version,revision:snapshot.revision}:null;
}
const same=(left,right)=>Boolean(left)&&['resourceId','status','version','revision'].every(key=>left[key]===right[key]);

/**
 * An isolated, opt-in runner. Applications must supply their original selected
 * reading and authoritative in-memory workspace, never a generated suggestion.
 * The returned closure exposes no named write handler or free-form SOP executor.
 */
export function createLocalTransitionRunner({catalogText,directionsText,workspace,policyText='',snapshotProviders={}}){
    const directions=directionsFrom(directionsText);
    const catalog=loadCatalog(catalogText);
    const preparedCatalog=prepareCatalog(catalogText);
    if(typeof policyText!=='string'||policyText.length>8192)throw TypeError('Expected bounded local execution policy');
    if(policyText){
        const checked=checkSemanticGoal(policyText,{mode:'context'});
        if(!checked.ok||checked.wires.some(wire=>wire.type!=='semantic-goal.preference')){
            throw TypeError('Local transition policy accepts valid preference wires only');
        }
    }
    if(typeof workspace?.view!=='function'||typeof workspace?.mutate!=='function')throw TypeError('Expected the local conversation workspace');
    const inspectors=new Map([['local.inspect',current]]);
    const extras=Object.entries(snapshotProviders);
    if(extras.length>7||extras.some(([name,provider])=>inspectors.has(name)||name==='local.verify'||
        name==='local.transition'||typeof provider!=='function'))throw TypeError('Invalid local snapshot provider');
    for(const [name,provider] of extras)inspectors.set(name,provider);
    return async function submit({text,reading,phase,signal}={}){
        if(phase!=='original'||reading?.error||!Array.isArray(reading?.unread)||reading.unread.length||
            !Array.isArray(reading.goals)||reading.goals.length!==1)return {status:'unauthorized',applied:false};
        const meaning=semanticAuthority(reading.goals[0]?.sop,directions);
        if(!meaning||!originalImperative(text,reading.syntax,meaning))return {status:'unauthorized',applied:false};
        const {direction,target}=meaning;
        const domainContextText=serializeNativeFacts([{
            concept:'local-transition-authority',resourceId:target,fromState:direction.from,toState:direction.to,
        }],{catalog});
        const requestText='@g semantic-goal.task concept="reach-local-task-state" property='+JSON.stringify(direction.to)+
            ' agent=assistant theme='+JSON.stringify(target);
        let inspected=null, confirmed=null, disposition='unavailable', applied=false, invokedWrite=false;
        const invoke=({tool,args,operation})=>{
            signal?.throwIfAborted();
            const observed=(outcome,facts=[])=>makeNativeObservation({operation,tool:tool.name,outcome,facts,catalog});
            if(args.resourceId!==target)throw Error('Operation does not match the authorized resource');
            const update=current(workspace,target);
            const inspect=inspectors.get(tool.handler);
            if(inspect&&tool.kind==='read'){
                const view=inspect===current?update:inspect(workspace,target);
                if(view!==update&&!same(view,update))throw Error('Snapshot provider disagrees with the authoritative record');
                if(!update){disposition='missing';return observed('missing');}
                inspected=update;
                if(![direction.from,direction.to].includes(update.status))disposition='ineligible';
                return observed('ok',[{concept:'local-task-snapshot',...update}]);
            }
            if(tool.handler==='local.verify'&&tool.kind==='read'){
                if(args.status!==direction.to||!same(update,args)){
                    disposition=applied?'unverified':'conflict';
                    return observed('conflict');
                }
                confirmed=update;
                return observed('ok',[{concept:'local-task-verified',...update}]);
            }
            if(tool.handler!=='local.transition'||tool.kind!=='write'||invokedWrite||
                args.fromState!==direction.from||args.toState!==direction.to)throw Error('Operation exceeds the original authorization');
            invokedWrite=true;
            if(!same(update,inspected)||update?.status!==args.fromState||
                update.version!==args.version||update.revision!==args.revision){
                disposition='conflict';
                return observed('conflict');
            }
            let receipt;
            try{
                receipt=workspace.mutate(direction.mutation,{taskId:target,expectedRevision:args.revision,
                    reason:'Explicit local task transition.'},{operationId:operation});
            }catch(error){
                if(error?.code!=='conflict')throw error;
                disposition='conflict';
                return observed('conflict');
            }
            applied=true;
            const recorded={
                resourceId:receipt?.task?.id,status:receipt?.task?.status,
                version:receipt?.task?.version,revision:receipt?.revision,
            };
            if(recorded.resourceId!==target||recorded.status!==direction.to||
                recorded.version!==args.version+1||recorded.revision!==args.revision+1){
                disposition='unverified';
                return observed('unverified');
            }
            return observed('ok',[{concept:'local-task-commit',...recorded}]);
        };
        const result=await runAgent({catalogText,preparedCatalog,requestText,contextText:policyText,domainContextText,invoke,signal,
            limits:{maxSteps:8,maxCost:20}});
        if(result.status==='solved'&&confirmed&&same(current(workspace,target),confirmed)){
            return {status:applied?'changed':'unchanged',applied,resource:confirmed,requestText,result};
        }
        return {status:applied?'unverified':disposition,applied,requestText,result};
    };
}
