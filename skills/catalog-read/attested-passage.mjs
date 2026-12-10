import {result} from '../../tools/default/reasoning-common.mjs';
import {hasNativePassageFieldSupport} from '../evidence-qa/relation-verification.mjs';
import {attestedEffect,attestedInput,attestedObservation,attestedPorts,trustAttestation} from './attested-tools.mjs';
import {verifyPublicPropertySpan} from './passage-property.mjs';
import {verifyPassageIdentity} from './passage-identity.mjs';

const sources='attested-property-source-candidates';
const span='attested-property-span-candidate';
const ports={attestation:'attestation',field:'field'};
const observed=concept=>({concept,inputRole:'input',required:true,parameters:{...ports,value:'value'},
    fields:{input:'Record',attestation:'Record',field:'string',value:'Record'}});
const needs=(concept,as)=>({concept,as,inputRole:'input',valueRole:'value',parameters:ports});
const unresolved=(reason,obligation)=>result({reason,obligation},
    'The cited source did not establish the requested field for that earlier mention.',{status:'not-found',epistemic:'summary'});

function reader(name,description,observedFacts,prerequisites,run) {
    return {
        name,description,kind:'read',family:'knowledge',nativeParameters:true,inputFields:attestedInput,
        parameters:attestedPorts,observedFacts,prerequisites,continueOnMiss:true,
        async run(input,context) {
            const {attestation,field}=context.parameters??{};
            if(!trustAttestation(attestation,input)||!hasNativePassageFieldSupport(field))
                return unresolved('unsupported-attested-property',{field});
            const request=context.catalogFacts?.bindAttested?.(input,attestation,field);
            if(!request)return unresolved('invalid-attested-demand',{field,turn:attestation.turn});
            return run(input,context,{attestation,field,entity:request.entity,label:request.label,recovery:request.recovery});
        }
    };
}
function candidate(input,{attestation,field},concept,value,summary) {
    return result(value,summary,{epistemic:'candidate',facts:[{concept,input,attestation,field,value}]});
}

export const attestedPassageTools=[
    reader('attested-property.find-sources','Find bounded public evidence about the user-attested subject.',[observed(sources)],[],
        async (input,{passageSearch,signal},request)=>{
            const {entity,label,field}=request;
            if(typeof passageSearch!=='function')return unresolved('missing-source-provider',{entity,field});
            const search=await passageSearch();
            const page=await search.search(entity+' '+label,{limit:5,signal});
            const rows=(page?.passages??[]).filter(passage=>passage?.sourceType!=='user'&&
                typeof passage.url==='string'&&passage.url.startsWith('https://')&&verifyPassageIdentity(passage,entity));
            if(rows.length!==1)return unresolved(rows.length?'ambiguous-source-identity':'unverified-source-identity',
                {entity,field,choices:rows.map(({id,title,url})=>({id,title,url}))});
            return candidate(input,request,sources,{passages:rows},'One scoped source needs verification.');
        }),
    reader('attested-property.propose-span','Propose a literal span from the scoped public evidence.',[observed(span)],
        [needs(sources,'retrieval')],async (input,{evidence,passageQA,signal},request)=>{
            const {entity,field}=request;
            const passages=evidence?.retrieval?.passages;
            if(passages?.length!==1||typeof passageQA!=='function')return unresolved('missing-span-provider',{entity,field});
            const qa=await passageQA();
            const proposal=await qa.answer({question:input.text,passages},{signal});
            if(proposal?.status!=='answered'||typeof proposal.answer!=='string'||!proposal.answer||
                !proposal.evidence||!Number.isFinite(proposal.confidence)||proposal.confidence<0||proposal.confidence>1)
                return unresolved('span-unavailable',{entity,field});
            const {passageId,start,end}=proposal.evidence;
            return candidate(input,request,span,{answer:proposal.answer,passageId,start,end},
                'A candidate literal span needs independent verification.');
        }),
    reader('attested-property.verify-span','Verify exact source identity, requested property and literal cited range.',[attestedEffect],
        [needs(sources,'retrieval'),needs(span,'proposal')],async (input,{evidence},request)=>{
            const {entity,attestation,field}=request;
            const verified=verifyPublicPropertySpan({input,entity,field,proposal:evidence?.proposal,
                passages:evidence?.retrieval?.passages});
            if(!verified.ok)return unresolved(verified.reason,verified.obligation);
            const {summary,citation}=verified.effect;
            return result({answer:verified.answer,citations:[citation],recovery:request.recovery},summary,{epistemic:'observed',evidence:[citation],
                facts:[attestedObservation(input,attestation,verified.effect)]});
        })
];
