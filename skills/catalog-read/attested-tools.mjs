import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {collectSourceMentions,mentionConcept,mentionScope} from './source-attestation.mjs';
import {sourceRecordFacts} from './facts.mjs';

export const attestedProperty='attested-source-property';
const ref=id=>({$ref:id});
export const attestedIntent='answer.attested-source-field';
const envelope={input:'Record',attestation:'Record',field:'string',selector:'Record',summary:'string',citation:'Record',
    numericValue:'number?',textValue:'string?'};
const stop=()=>result({reason:'unverified-attested-source'},'The source did not verify the requested field for that earlier mention.',
    {status:'not-found',epistemic:'summary'});
export const attestedSourceSchemas=[
    {concept:mentionConcept,mode:'state',memory:'session',keys:['scope','bucket','slot'],provide:false,
        fields:{scope:'string',turn:'integer',bucket:'integer',slot:'integer',lookup:'string',attestation:'Record'}},
    {concept:'public-reference-window',mode:'state',memory:'session',keys:['scope'],provide:false,
        fields:{scope:'string',turn:'integer',first:'integer',last:'integer'}}
];
export function sourceAttestationWindow(turn) {
    return {concept:'public-reference-window',scope:mentionScope,turn,first:Math.max(1,turn-2),last:turn-1};
}
export const attestedEffect={concept:attestedProperty,inputRole:'input',required:true,
    parameters:{attestation:'attestation',field:'field'},fields:envelope};
export const attestedPorts=[field('attestation','Record'),field('field','string')];
export const attestedInput=[field('sop','string'),field('text','string'),field('syntax','string'),field('turn','integer')];

export function trustAttestation(mention,input) {
    if(!mention||!Number.isSafeInteger(input?.turn)||input.turn<2||
        !Number.isSafeInteger(mention.turn)||mention.turn<input.turn-2||mention.turn>=input.turn||
        typeof mention.name!=='string')return false;
    return collectSourceMentions({sop:mention.semanticGoal,text:mention.original,scope:mention.scope,turn:mention.turn})
        .some(row=>row.lookup===mention.lookup&&row.attestation.name===mention.name&&
            row.attestation.start===mention.start&&row.attestation.end===mention.end&&
            row.attestation.origin===mention.origin&&row.attestation.role===mention.role);
}
export function attestedCatalogRequest(input,{field}) {
    const writer=createValueWriter('attestation');
    return emitSemantic([
        {id:ref('task'),type:'semantic-goal.task',concept:attestedIntent,agent:'assistant',
            theme:writer.lower('theme',input),property:writer.lower('property',field),source:ref('mention')},
        {id:ref('mention'),type:'semantic-goal.query',concept:'eligible-source-attestation',time:input.turn,
            source:writer.lower('source',mentionScope)},
        ...writer.wires
    ]);
}
export function attestedObservation(input,attestation,effect) {
    const {selector,field,summary,citation,numericValue,textValue}=effect;
    return {concept:attestedProperty,input,attestation,selector,field,summary,citation,
        ...(numericValue!==undefined&&{numericValue}),...(textValue!==undefined&&{textValue})};
}
export const attestedCatalogTool={
    name:'knowledge.read-attested-source-field',kind:'read',family:'knowledge',nativeParameters:true,
    description:'Ground the user-attested name through a complete public catalog record and verify the requested field.',
    inputFields:attestedInput,parameters:attestedPorts,continueOnMiss:true,
    observedFacts:[...attestedSourceSchemas,...sourceRecordFacts,attestedEffect],
    async run(input,{catalogFacts,parameters,signal}) {
        const {attestation,field}=parameters??{};
        if(!trustAttestation(attestation,input))return stop();
        const reading=catalogFacts?.bindAttested?.(input,attestation,field);
        if(!reading)return stop();
        const output=await catalogFacts.readAttested(reading,{signal});
        if(output?.status==='ok') {
            const fieldFact=output.facts.find(row=>row.concept==='source-field');
            return {...output,facts:[attestedObservation(input,attestation,fieldFact)]};
        }
        return output??stop();
    }
};
