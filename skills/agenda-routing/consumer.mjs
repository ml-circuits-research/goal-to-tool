import {parseSop,validateWires} from '../../lib/sop.mjs';
import {isRef,stableKey,unboxData} from '../../lib/terms.mjs';
import {decodeValueReference} from '../../lib/values.mjs';

const field=(type,required=true)=>({type,required});
const fields={binding:field('string'),access:field('string'),soft:field('boolean',false),
    intent:field('string',false),'legacy-only':field('boolean',false),'reference-on-miss':field('boolean',false)};
const schemas={'consumer.lowerer':{open:false,fields}};
const unmatched=Object.freeze({status:'unmatched'});
const referenceConflict=Object.freeze({status:'needs_input',reason:'conflicting-goal-projections',
    message:'Please name the action and its target more explicitly.'});
const readKinds=new Set(['pure','read']);
const safeText=(value,limit)=>typeof value==='string'&&value.trim().length>0&&value.length<=limit&&
    !/[\p{Cc}\p{Cf}]/u.test(value);
const folded=value=>value.normalize('NFKC').toLowerCase().trim().replace(/[.!?]+$/u,'')
    .replace(/^(?:the|a|an)\s+/u,'').replace(/\s+/gu,' ');
const choiceOrder=(left,right)=>left<right?-1:left>right?1:0;

function describeValue(value){
    if(value===undefined)return 'not supplied';
    const scalar=item=>item===null||typeof item==='boolean'||Number.isFinite(item)||safeText(item,64);
    if(!scalar(value)&&!(Array.isArray(value)&&value.length<=6&&value.every(scalar)))return null;
    const label=JSON.stringify(value);
    return label.length<=100?label:null;
}

function describeInputs(requestText){
    try {
        const {wires}=parseSop(requestText);
        const [root]=wires;
        if(Object.keys(root).some(key=>!['id','type','concept','agent','theme'].includes(key)))return null;
        if(root.theme===undefined&&wires.length===1)return {};
        if(!isRef(root.theme))return null;
        const seen=new Set();
        const decoded=decodeValueReference(root.theme,wires,{used:seen});
        const input=decoded.handled&&unboxData(decoded.value);
        return input&&typeof input==='object'&&!Array.isArray(input)&&seen.size===wires.length-1?
            input:null;
    } catch {
        return null;
    }
}

function describeIssues(options){
    const messages=[...new Set(options.map(row=>row.message).filter(message=>safeText(message,180)))].sort(choiceOrder);
    return {status:'needs_input',reason:'competing-grounding-issues',
        message: messages.length ? messages.slice(0,3).join('\n') :
            'I need a clearer request before I can act. Please specify the action and what it applies to.'};
}

export function createGoalConsumer({source,lowerers,definitions,nativeIntents=false,intentSource='',resolveGivens}){
    const {wires}=parseSop(source);
    const errors=validateWires(wires,schemas);
    if(errors.length||wires.length>32||new Set(wires.map(row=>row.binding)).size!==wires.length)
        throw new Error('Invalid semantic consumer declarations '+errors.join('; '));
    const bindings=wires.filter(row=>!nativeIntents||!row['legacy-only']);
    if(bindings.some(row=>typeof lowerers[row.binding]!=='function'||
        !['read','claim'].includes(row.access)||row.intent&&!/^answer\.[a-z][a-z0-9.-]+$/u.test(row.intent)))
        throw new Error('Invalid semantic consumer binding');
    const tools=new Map(definitions.map(tool=>[tool.name,tool]));
    const intents=new Map(nativeIntents ? parseSop(intentSource).wires
        .filter(wire=>wire.type==='routing.intent').map(wire=>[wire.name,wire.description]) : []);

    function readChoices(actions,sop){
        if(actions.length>6)return referenceConflict;
        const options=actions.map(plan=>({plan, input:describeInputs(plan.requestText),
            description:plan.intent?intents.get(plan.intent):tools.get(plan.tool)?.description}));
        if(options.some(({plan,input,description})=>plan.status!=='grounded'||!input||
            !readKinds.has(tools.get(plan.tool)?.kind)||!safeText(description,160)))
            return referenceConflict;
        const keys=[...new Set(options.flatMap(row=>Object.keys(row.input)))].sort(choiceOrder);
        const differing=keys.filter(key=>new Set(options.map(row=>stableKey(row.input[key]))).size>1);
        const choices=[];
        for(const {plan,input,description} of options){
            const parts=[];
            for(const key of differing){
                const value=describeValue(Object.hasOwn(input,key)?input[key]:undefined);
                if(value===null||!/^[a-z][a-z0-9_-]{0,31}$/iu.test(key))return referenceConflict;
                parts.push(key+' '+value);
            }
            const label=description.trim().replace(/[.]$/u,'')+(parts.length?' ('+parts.join(', ')+')':'');
            if(label.length>260)return referenceConflict;
            choices.push({label,terms:[],plan});
        }
        if(new Set(choices.map(choice=>folded(choice.label))).size!==choices.length)
            return referenceConflict;
        choices.sort((a,b)=>choiceOrder(folded(a.label),folded(b.label)));
        const question='Which read should I run?';
        return {status:'needs_input',reason:'read-intent-choice',kind:'read-intent',
            question,message:question,choices,semantic:sop};
    }

    function permits(row,next) {
        const tool=tools.get(next.tool);
        if(!tool||(!['pure','read'].includes(tool.kind)&&
            !(row.access==='claim'&&tool.kind==='write'&&tool.family==='session-claims')))return false;
        if(next.intent&&!intents.has(next.intent))return false;
        try {
            const [request]=parseSop(next.requestText).wires;
            return request?.type==='semantic-goal.task'&&request.concept===(next.intent??next.tool);
        } catch {
            return false;
        }
    }

    function decide(sop,evidence){
        const actions=new Map(), decisive=[], deferred=[];
        for(const row of bindings){
            const next=lowerers[row.binding](sop,evidence,{intent:nativeIntents?row.intent:undefined});
            if(!next||next.status==='unmatched')continue;
            if(next.requestText){
                if(!permits(row,next))continue;
                const previous=actions.get(next.requestText);
                if(!previous||previous.status!=='grounded')
                    actions.set(next.requestText,row['reference-on-miss']?{...next,referenceOnMiss:true}:next);
            }else{
                (row.soft?deferred:decisive).push(next);
            }
        }
        const [action]=actions.values();
        if(actions.size>1)return readChoices([...actions.values()],sop);
        if(action&&decisive.some(row=>row.status==='ambiguous'))return describeIssues(decisive);
        if(action)return action;
        const options=decisive.length?decisive:deferred;
        if(new Set(options.map(row=>JSON.stringify([row.status,row.reason,row.message]))).size>1)
            return describeIssues(options);
        return options[0]??unmatched;
    }
    return (sop,evidence)=>{
        const direct=decide(sop,evidence);
        if(direct.status!=='unmatched')return direct;
        const resolved=resolveGivens?.(sop);
        if(!resolved)return direct;
        const plan=decide(resolved.request,evidence);
        return ['grounded','needs_input'].includes(plan.status)?{...plan,
            evidence:{...plan.evidence,satisfiedGivens:resolved.used,original:sop}}:direct;
    };
}
