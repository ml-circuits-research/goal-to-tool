import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {answerFactualQuery,readFactualQuery} from '../factual/index.mjs';
import {propertyEffect,propertyObservation} from './property-evidence.mjs';

const miss=(reason='source-property-unestablished')=>
    result({reason},'This source did not establish the requested property.',{status:'not-found',epistemic:'summary'});

function confirmedProperty(input,{entity,field}={}) {
    const sop=input?.sop;
    if(input?.sourceId!==undefined||input?.catalogChoice!==undefined||
        typeof sop!=='string'||sop.length>8192||!checkSemanticGoal(sop).ok)return null;
    const projected=readFactualQuery(sop);
    if(!projected||projected.alternativeAttribute||projected.entity!==entity||projected.attribute!==field)return null;
    // These heterogeneous stores cannot reliably discharge these constraints.
    if(parseSop(sop).wires.some(wire=>wire.animacy!==undefined||wire.gender!==undefined))return null;
    return projected;
}
function verifiedResult(input,{entity,attribute:field},{record,profile,summary,citations,values,sourceField,schemaSlot}) {
    if(typeof record!=='string'||!record||!citations.length||citations.some(citation=>
        typeof citation?.id!=='string'||!citation.id||typeof citation.url!=='string'||!citation.url.startsWith('https://')))return miss('unverified-source-citation');
    const [citation]=citations;
    const selector={record:citation.id,name:entity,source:citation.source,profile,entity:record,
        sourceUrl:citation.url,sourceField,...(schemaSlot!==undefined&&{schemaSlot}),
        ...(citation.sourceRevision&&{revision:citation.sourceRevision})};
    return result({entity:record,field,values,citations},summary,{epistemic:'observed',evidence:citations,
        facts:[propertyObservation(input,entity,{selector,field,summary,citation,citations})]});
}

function provider(name,cost,description,read) {
    return semanticTool({name,cost,description,kind:'read',family:'knowledge',nativeParameters:true,continueOnMiss:true,
        inputFields:['sop','text','syntax'].map(key=>field(key,'string')),
        parameters:[field('entity','string'),field('field','string')],observedFacts:[propertyEffect],
        async run(input,context) {
            const requested=confirmedProperty(input,context.parameters);
            return requested?read(input,requested,context):miss('unsupported-source-property-scope');
        }
    });
}

export const structuredPropertyTools=Object.freeze([
    provider('knowledge.offer-factual-source-property',1,
        'Establish a property from a uniquely named record in the imported factual source snapshots.',
        async (input,requested,{factualStore,signal})=>{
            const answer=await answerFactualQuery(input.sop,{store:factualStore,signal,includeIdentity:true});
            if(answer.status!=='ok'||!answer.complete||answer.epistemic!=='observed')return miss(answer.status);
            const {identity,entity,attribute,values}=answer.value;
            const citations=await Promise.all(values.map(async ({id,source,observedAt})=>{
                const publication=await factualStore.describeSource?.(source);
                return {...publication,id,source,title:source,observedAt};
            }));
            return verifiedResult(input,requested,{record:identity,profile:'factual-snapshots',sourceField:attribute,
                summary:'The source records '+requested.attribute+' for '+entity+' as '+
                    values.map(({value,unit})=>unit?value+' '+unit:value).join(', ')+'.',citations,values});
        }),
    provider('knowledge.offer-world-source-property',3,
        'Establish a declared property using a unique name match and source-attributed world assertions.',
        async (input,requested,{worldCatalog,signal})=>{
            const {entity,attribute}=requested;
            const budget=400_000;
            const names=await worldCatalog?.find(entity,{signal,maxBytes:budget,limit:2});
            if(names?.status!=='ok'||!names.complete||names.candidates?.length!==1)return miss('unresolved-source-entity');
            const [owner]=names.candidates;
            if(!owner.id||!owner.type||!owner.world||!Number.isSafeInteger(names.bytes)||names.bytes<0||names.bytes>=budget)
                return miss('unverified-source-entity');
            const read=await worldCatalog.lookup({entity,attribute,record:owner.id,type:owner.type,world:owner.world},
                {signal,maxBytes:budget-names.bytes});
            if(read?.status!=='ok'||!read.complete||read.entity?.id!==owner.id||read.entity?.type!==owner.type||
                read.entity?.world!==owner.world||!read.schemaSlot||!read.attribute||!read.values?.length)return miss(read?.status??'unavailable');
            const values=read.values;
            const citations=values.map(({value,...citation})=>citation);
            return verifiedResult(input,requested,{record:owner.id,profile:'knowledge-worlds',sourceField:read.attribute,schemaSlot:read.schemaSlot,
                summary:'The catalog records '+attribute+' for '+owner.name+' as '+
                    [...new Set(values.map(entry=>entry.value))].join(', ')+'.',citations,values});
        })
]);
