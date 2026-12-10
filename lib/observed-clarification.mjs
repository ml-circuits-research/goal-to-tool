import {parseObservation} from './observations.mjs';
import {parseSop} from './sop.mjs';
import {checkSemanticGoal} from './semantic-goal.mjs';
import {createValueWriter,decodeValueReference,emitSemantic} from './values.mjs';
import {isRef,stableKey,unboxData} from './terms.mjs';
import {matchesDatatype} from './types.mjs';

const concept='observed-input-ambiguity';
const safeKey=/^[A-Za-z][A-Za-z0-9_]{0,63}$/u;
const short=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!/[\p{Cc}]/u.test(value);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const ref=id=>({$ref:id});

function taskInput(request) {
    if(!checkSemanticGoal(request).ok)return null;
    const wires=parseSop(request).wires;
    const [root]=wires;
    if(root?.type!=='semantic-goal.task'||root.agent!=='assistant'||!isRef(root.theme))return null;
    const used=new Set();
    const literal=decodeValueReference(root.theme,wires,{used});
    if(!literal.handled)return null;
    const input=unboxData(literal.value);
    return record(input)?{root,wires,used,input}:null;
}

function inputField(tool,catalog,binding) {
    const inputType=catalog.types.get(tool.params.find(port=>port.name==='input')?.datatype);
    const field=inputType?.kind==='record'&&inputType.fields.get(binding);
    return field&&!field.required?field:null;
}
function declaredBindings(tool,catalog) {
    const outcome=tool.kind==='read'&&tool.outcomes.get('not-found');
    return outcome?.action==='continue'?outcome.observe.flatMap(({pattern})=>
        pattern.concept===concept&&typeof pattern.binding==='string'&&inputField(tool,catalog,pattern.binding)
            ?[pattern.binding]:[]):[];
}
/** Restrict retry to read contracts that explicitly support all selected bindings. */
export function refinementInvoker(invoke,catalog,bindings) {
    if(!bindings.length)return invoke;
    const availability=new Map(invoke.availability?.map(item=>[item.tool,item]));
    for(const tool of catalog.tools){
        const declared=declaredBindings(tool,catalog);
        if(!bindings.every(binding=>declared.includes(binding)))
            availability.set(tool.name,{tool:tool.name,available:false,reason:'The selected input is outside this contract.'});
    }
    return Object.assign((...args)=>invoke(...args),{availability:[...availability.values()]});
}

/** Select an accepted read miss carrying a statically authorized optional input binding. */
export function observedClarification(request,observations,catalog,maxOptions) {
    let task;
    for(const operation of [...observations].reverse()){
        if(!operation.accepted)continue;
        const tool=catalog.tools.find(item=>item.name===operation.tool&&item.kind==='read');
        const declared=tool&&declaredBindings(tool,catalog);
        if(!declared?.length)continue;
        task??=taskInput(request);
        if(!task)return null;
        const observation=parseObservation(operation.text,{tool:tool.name,operation:operation.operation,catalog});
        if(observation.outcome!=='not-found')continue;
        for(const fact of observation.facts.filter(row=>row.concept===concept&&row.polarity==='positive')){
            const {binding,label,options}=fact;
            if(stableKey(unboxData(fact.input))!==stableKey(task.input)||
                !declared.includes(binding)||
                !safeKey.test(binding)||!short(label,120))continue;
            const field=inputField(tool,catalog,binding);
            if(Object.hasOwn(task.input,binding))continue;
            const alternatives=unboxData(options);
            if(!Array.isArray(alternatives)||alternatives.length<2||alternatives.length>maxOptions||
                alternatives.some(option=>!record(option)||Object.keys(option).length!==3||
                    !short(option.id,80)||option.id!==option.id.trim()||!short(option.label,150)||!Object.hasOwn(option,'value')||
                    !matchesDatatype(option.value,field.datatype,catalog.types))||
                new Set(alternatives.map(option=>option.id.toLowerCase())).size!==alternatives.length)continue;
            return {binding,label,options:alternatives};
        }
    }
    return null;
}

/** Add only the unanswered value. Each pre-existing semantic field is preserved. */
export function bindObservedChoice(request,binding,value) {
    const task=taskInput(request);
    if(!task||!safeKey.test(binding)||Object.hasOwn(task.input,binding))throw Error('The requested binding is already present');
    const {root,wires,used,input}=task;
    const ids=wires.map(row=>row.id.$ref);
    let prefix='observed_selection';
    while(ids.some(id=>id.startsWith(prefix+'_')))prefix+='x';
    const writer=createValueWriter(prefix);
    root.theme=writer.lower('theme',{...input,[binding]:value});
    const all=[...wires,...writer.wires], byId=new Map(all.map(row=>[row.id.$ref,row]));
    const reachable=new Set(), queue=[root.id];
    for(const reference of queue){
        if(reachable.has(reference.$ref))continue;
        reachable.add(reference.$ref);
        for(const [key,item] of Object.entries(byId.get(reference.$ref)??{}))
            if(key!=='id')queue.push(...[item].flat().filter(isRef));
    }
    const bound=emitSemantic(all.filter(row=>!used.has(row.id.$ref)||reachable.has(row.id.$ref)),{sourceText:request});
    if(!checkSemanticGoal(bound).ok)throw Error('Selected input does not form a valid semantic goal');
    return bound;
}

export function observedChoiceQuestion(clarification) {
    const {label,options}=clarification;
    return {kind:'observed-choice',
        circuit:emitSemantic([{id:ref('clarification'),type:'semantic-goal.query',concept:'choose',quantity:'asked',
            minimum:1,maximum:options.length}]),
        cnl:'Which '+label+' should I use? '+options.map((option,index)=>(index+1)+'. '+option.label).join(' · ')+
            ' Reply with a listed ID or number, or Cancel.'};
}
