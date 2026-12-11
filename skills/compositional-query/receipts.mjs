import {parseObservation} from '../../lib/observations.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {stableKey,unboxData} from '../../lib/terms.mjs';

const plain=fact=>Object.fromEntries(Object.entries(fact).map(([key,value])=>[key,unboxData(value)]));

export function acceptedReads(run,catalog,{kinds=['read']}={}){
    const accepted=new Set(parseSop(run.traceText??'').wires.filter(row=>row.type==='agent.event'&&row.kind==='observed')
        .map(row=>row.operation));
    return run.observations.flatMap(row=>{
        if(!accepted.has(row.operation))return [];
        const call=run.calls.find(call=>call.operation===row.operation&&call.tool===row.tool);
        if(!call||!kinds.includes(catalog.tools.find(tool=>tool.name===call.tool)?.kind))return [];
        const observation=parseObservation(row.text,{operation:row.operation,tool:row.tool,catalog});
        const receipts=observation.facts.filter(fact=>fact.concept==='cognition-result'&&fact.tool===call.tool);
        if(receipts.length!==1)return [];
        const receipt=plain(receipts[0]);
        if(stableKey(receipt.input)!==stableKey(call.args))return [];
        return [{facts:observation.facts,receipt}];
    });
}
