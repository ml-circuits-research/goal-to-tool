import {makeSemanticToolObservation} from '../../lib/observations.mjs';
import {isRecord} from './reasoning-common.mjs';

const statuses=new Set(['ok','partial','invalid','not-found']);
const epistemic=new Set(['entailed','hypothesis','candidate','observed','summary']);

/** The public tool returns a complete circuit. Its internal algorithm can use ordinary bounded data. */
export function semanticTool(definition) {
    if(definition.resultMode==='sop')return definition;
    const evaluate=definition.run;
    return {
        ...definition,
        resultMode:'sop',
        async run(input,context={}) {
            const {catalog,toolName=this.name,operationId}=context;
            const output=await evaluate(input,context);
            if(!output||!statuses.has(output.status)||output.complete!==(output.status==='ok')||
                !epistemic.has(output.epistemic)||!isRecord(output.value)||!Array.isArray(output.evidence)||
                typeof output.summary!=='string')throw Error('Tool '+toolName+' returned invalid internal result data');
            const receipt={concept:'cognition-result',tool:toolName,input,status:output.status,complete:output.complete,
                usable:output.status==='ok'||output.status==='partial',epistemic:output.epistemic,value:output.value,
                evidence:output.evidence,summary:output.summary};
            const domain=output.facts??[];
            return makeSemanticToolObservation({operation:operationId,tool:toolName,outcome:output.status,catalog,
                facts:[receipt,...domain],coverage:output.coverage});
        }
    };
}
