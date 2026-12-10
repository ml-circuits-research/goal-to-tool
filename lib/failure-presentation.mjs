import {parseSop, validateWires} from './sop.mjs';
import {matchRecord, stableKey, subst, isGround} from './terms.mjs';
import {inputBindings} from './execution-protocol.mjs';
import {parseObservation} from './observations.mjs';
import {isNativeObservation, parseNativeObservation} from './native-facts.mjs';

const fields = Object.fromEntries(['tool','outcome','message','absence','question'].map(name=>
    [name,{type:'string',required:['tool','outcome','message'].includes(name)}]));
const schema = {'presentation.failure':{open:false,fields}};
const publicLine = text => typeof text==='string' && Boolean(text.trim()) && text.length<=360 &&
    !/[\u0000-\u001F\u007F]/u.test(text);

/** Compile presentation-only metadata without changing tool contracts, fingerprints or planning. */
export function compileFailurePresentation(catalog, source = '', extra = []) {
    if(typeof source!=='string'||source.length>32_768||!Array.isArray(extra)||extra.length>128) {
        throw TypeError('Invalid failure presentation profile');
    }
    const {wires}=parseSop(source);
    if(wires.length+extra.length>128||validateWires(wires,schema).length)throw TypeError('Invalid failure presentation declaration');
    const byTool=new Map(catalog.tools.map(tool=>[tool.name,tool]));
    const notices=new Map();
    const keyFor=(tool,outcome)=>tool+'\x00'+outcome;
    for(const {tool,outcome,message,absence,question} of [...wires,...extra]){
        const contract=byTool.get(tool), accepted=contract?.outcomes.get(outcome);
        const key=keyFor(tool,outcome);
        if(!accepted||!['read','pure'].includes(contract.kind)||accepted.applied!=='none'||
            !['continue','stop'].includes(accepted.action)||!publicLine(message)||
            (question!==undefined&&(!publicLine(question)||!question.endsWith('?')))||notices.has(key)){
            throw TypeError('Unsafe or duplicate failure presentation: '+tool+'/'+outcome);
        }
        const negative=absence===undefined?[]:accepted.observe.filter(entry=>entry.required&&
            entry.pattern.concept===absence&&entry.pattern.polarity==='negative');
        if((accepted.action==='continue'&&negative.length!==1)||(absence!==undefined&&negative.length!==1)){
            throw TypeError('A continuing outcome needs a unique required negative observation: '+tool+'/'+outcome);
        }
        notices.set(key,{message,question,negative:negative[0]?.pattern});
    }
    return result=>present(result,catalog,byTool,notices,keyFor);
}

function present(result,catalog,byTool,notices,keyFor) {
    if(!notices.size||!['blocked','tool_stopped'].includes(result?.status)||!result.calls?.length) return null;
    let events;
    try{events=parseSop(result.traceText??'').wires.filter(row=>row.type==='agent.event'&&row.kind==='observed');}
    catch{return null;}
    // Disable concise replacement if an operation was unreconciled or could
    // have applied an effect. The existing response keeps the activity trace.
    const accepted=new Map();
    for(const event of events){
        if(accepted.has(event.operation))return null;
        accepted.set(event.operation,event);
    }
    for(const call of result.calls){
        const event=accepted.get(call.operation);
        const contract=byTool.get(call.tool);
        if(call.recoveryOf||event?.tool!==call.tool||contract?.outcomes.get(event?.outcome)?.applied!=='none'){
            return null;
        }
    }
    const call=result.calls.at(-1), event=accepted.get(call.operation), tool=byTool.get(call.tool);
    const notice=notices.get(keyFor(call.tool,event.outcome));
    if(!notice)return null;
    const evidence=result.observations?.filter(row=>row.operation===call.operation&&row.tool===call.tool);
    if(evidence?.length!==1)return null;
    let observed;
    try{
        const text=evidence[0].text;
        // The observed event already records successful footprint validation.
        // Re-parse by operation and tool identity, without reconstructing the
        // executive's private variable bindings from public call telemetry.
        observed=(isNativeObservation(text)?parseNativeObservation:parseObservation)(text,{
            operation:call.operation,tool:call.tool,catalog
        });
    }catch{return null;}
    if(observed.outcome!==event.outcome)return null;
    const outcome=tool.outcomes.get(event.outcome);
    if(result.status==='tool_stopped')return outcome.action==='stop'?{message:notice.message,question:notice.question}:null;
    if(outcome.action!=='continue'||!notice.negative)return null;
    let negative;
    try{negative=subst(notice.negative,inputBindings(tool,call.args));}catch{return null;}
    if(!isGround(negative)||!observed.facts.some(fact=>matchRecord(negative,fact,new Map())))return null;
    const records=result.history?.filter(record=>record.active)??[];
    if(!records.some(record=>record.source===call.tool&&matchRecord(negative,record.fact,new Map())))return null;
    const positive={...negative,polarity:'positive'};
    if(records.some(record=>matchRecord(positive,record.fact,new Map())))return null;
    const terminal=result.assessments?.at(-1), failures=terminal?.search?.failure;
    if(terminal?.objective?.ready!==false||terminal.search?.complete!==true||failures?.truncated||
        !failures?.events?.some(failure=>failure.kind==='exhausted_action'&&failure.provider===tool.id&&
            stableKey(failure.pattern)===stableKey(positive))) return null;
    return {message:notice.message,question:notice.question};
}
