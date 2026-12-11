import {runAgent} from '../../../lib/engine.mjs';
import {unboxData} from '../../../lib/terms.mjs';

export async function runProjected(installed,request,limits){
    if(!request.requestText)return null;
    const {catalogText,invoke}=installed.extend(request.catalogExtension);
    const start=performance.now();
    const run=await runAgent({catalogText,requestText:request.requestText,invoke,limits,readOnly:true});
    const elapsedMs=performance.now()-start;
    const finalFact=run.facts.find(row=>Object.entries(request.root).every(([key,value])=>row[key]===value));
    const work=run.assessments.flatMap(row=>row.search?.expansions===undefined?[]:[row.search.expansions]);
    return {status:run.status,elapsedMs,value:unboxData(finalFact?.value),finalFact,cost:run.spentCost,
        expansions:work.reduce((sum,value)=>sum+value,0),maxInvocation:Math.max(0,...work),
        finalProof:run.assessments.at(-1)?.objective?.trace,plans:run.plans,
        observations:run.observations,calls:run.calls};
}
