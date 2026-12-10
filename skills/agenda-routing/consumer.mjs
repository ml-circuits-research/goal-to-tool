import {parseSop,validateWires} from '../../lib/sop.mjs';

const field=(type,required=true)=>({type,required});
const fields={binding:field('string'),access:field('string'),soft:field('boolean',false),
    intent:field('string',false),'legacy-only':field('boolean',false),'reference-on-miss':field('boolean',false)};
const schemas={'consumer.lowerer':{open:false,fields}};
const unmatched=Object.freeze({status:'unmatched'});
const referenceConflict=Object.freeze({status:'needs_input',reason:'conflicting-goal-projections',
    message:'More than one action fits that reading. Which one did you mean?'});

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
    const intents=new Set(nativeIntents ? parseSop(intentSource).wires
        .filter(wire=>wire.type==='routing.intent').map(wire=>wire.name) : []);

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
        if(actions.size>1)return referenceConflict;
        if(action&&decisive.some(row=>row.status==='ambiguous'))return referenceConflict;
        if(action)return action;
        const options=decisive.length?decisive:deferred;
        if(new Set(options.map(row=>JSON.stringify([row.status,row.reason,row.message]))).size>1)
            return referenceConflict;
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
