import {stableKey} from '../../lib/terms.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {cited,matchesNestedRelation,nestedCandidate,nestedEvidence,nestedKey,nestedPorts,sourceValues} from './nested-investigation.mjs';

const portList=Object.entries(nestedKey).map(([key,type])=>field(key,type));
const read=(name,description,parameters,concept,output,run,parameterNeeds)=>semanticTool({
    name,description,kind:'read',family:'knowledge',cost:1,parameterOnly:true,nativeParameters:true,
    continueOnMiss:true,inputFields:[],parameters,outputs:[field(output,'Record')],parameterNeeds,
    observedFacts:[{concept,fields:{...nestedKey,[output]:'Record'},parameters:nestedPorts,outputs:{[output]:output}}],
    run
});
const miss=()=>result({},'The source did not establish related evidence for the scoped investigation.',
    {status:'not-found',epistemic:'summary'});
const observation=(concept,args,output,value,evidence)=>result({[output]:value},'Observed conditional source evidence.',
    {epistemic:'observed',evidence,facts:[{concept,...args,[output]:value}]});
const text=value=>typeof value==='string'&&value.trim()&&value.length<=240;

export function nestedRelationProbe({name,findCandidate}){
    return read(name,'Inspect one bounded source relation hypothesis for the established anchor.',portList,nestedCandidate,'candidate',
        async(args,context)=>{
            const demand=matchesNestedRelation(args);
            if(!demand)return miss();
            const candidate=await findCandidate({demand,anchor:args.subject},context);
            if(!candidate||!candidate.identity||!text(candidate.label)||!cited(candidate.citations)||
                stableKey(candidate.anchor)!==stableKey(args.subject))return miss();
            return observation(nestedCandidate,args,'candidate',candidate,candidate.citations);
        });
}

export function nestedPropertyProbe({name,findProperty}){
    return read(name,'Read the requested property for a source-attested conditional entity.',
        [...portList,field('candidate','Record')],nestedEvidence,'answer',
        async({candidate,...args},context)=>{
            const demand=matchesNestedRelation(args);
            if(!demand||!candidate?.identity||stableKey(candidate.anchor)!==stableKey(args.subject)||
                !text(candidate.label)||!cited(candidate.citations))return miss();
            const hit=await findProperty({demand,candidate},context);
            if(!hit||!cited(hit.citations)||!sourceValues(hit.values)||
                stableKey(hit.identity)!==stableKey(candidate.identity)||hit.field!==demand.continuation.field)return miss();
            return observation(nestedEvidence,args,'answer',{...hit,candidate},hit.citations);
        },[{concept:nestedCandidate,parameters:{...nestedPorts,candidate:'candidate'}}]);
}
