import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {namedCatalogIntent,namedCatalogRequest} from '../catalog-read/native-focus.mjs';
import {propertyEffect,propertyObservation} from '../catalog-read/property-evidence.mjs';
import {normalizeAlias} from './format.mjs';
import {readFactualQuery} from '../factual/index.mjs';

const intent='answer.recorded-graph-property';
const noResult=(message,status,value={})=>result(value,message,{status,epistemic:'summary'});
const inputFields=[field('entity','string'),field('attribute','string'),field('direction','string',false),
    field('sop','string',false),field('limit','integer',false)];

export function readGraphProperty(sop) {
    if(typeof sop!=='string'||sop.length>8192||!checkSemanticGoal(sop).ok)return null;
    const reading=readFactualQuery(sop);
    // A modifier order that exposes two distinct relation readings is unresolved.
    if(!reading||reading.alternativeAttribute)return null;
    return {entity:reading.entity,attribute:reading.attribute,direction:'forward',sop};
}
export function groundGraphProperty(sop) {
    const selector=readGraphProperty(sop);
    return selector?{status:'grounded',intent,requestText:cognitiveRequest(intent,selector),evidence:{originalSemanticGoal:sop}}:
        {status:'unmatched'};
}

const exactLabel=record=>record.aliases.length?record.aliases[0]+' ('+record.id+')':record.id;
function ambiguous(value,{entity,attribute},status = 'invalid') {
    function alternatives(choices,requested) {
        const labels=choices.slice(0,4).map(({id,aliases})=>{
            const alternative=aliases.find(label=>normalizeAlias(label)!==normalizeAlias(requested));
            const label=alternative??aliases[0];
            return label?'“'+label+'” ('+id+')':id;
        });
        return new Intl.ListFormat('en',{type:'disjunction'}).format(labels);
    }
    const clauses=[];
    if(value.entityChoices.length>1)
        clauses.push('For “'+entity+'”, did you mean '+alternatives(value.entityChoices,entity)+'?');
    if(value.relationChoices.length>1)
        clauses.push('For the relation “'+attribute+'”, did you mean '+alternatives(value.relationChoices,attribute)+'?');
    const cropped=value.truncated||value.entityChoices.length>4||value.relationChoices.length>4;
    if(cropped)clauses.push('There are more matches. An exact entity or relation ID will narrow this down.');
    const question=clauses.join(' ');
    return noResult(question,status,{...value,reason:'ambiguous-source-identity',question});
}
function describe(value,relation,requestedEntity) {
    const participants=value.values.map(exactLabel).join(', ');
    const matched=value.entity.aliases.find(alias=>alias.toLowerCase()===requestedEntity.toLowerCase());
    const entity=(matched??requestedEntity)+' ('+value.entity.id+')';
    const text=value.direction==='reverse'?
        'In Wikidata5M, records with '+relation+' '+entity+' include '+participants:
        'Wikidata5M records '+relation+' for '+entity+' as '+participants;
    return text+(value.complete?'.':' (more asserted rows were omitted by the limit).');
}
export const graphTools=[
    semanticTool({
        name:'knowledge.read-graph-property',kind:'read',family:'knowledge',inputFields,
        description:'Read all values of a uniquely identified forward or reverse relation in a Wikidata5M snapshot, within the declared limit.',
        observedFacts:[
            {concept:'recorded-graph-property',inputRole:'input',required:true,fields:{
                input:'Record',entity:'string',predicate:'string',direction:'string',objects:'Strings',summary:'string',sourceRevision:'string'
            }},
            {concept:'wikidata5m-source-edge',provide:false,required:true,fields:{
                subject:'string',predicate:'string',object:'string',sourceRow:'integer',sourceRevision:'string'
            }}
        ],
        async run(input,{graphStore,signal}) {
            if(!graphStore?.lookup)return noResult('The graph snapshot is unavailable.','invalid');
            if(input.sop!==undefined) {
                const confirmed=readGraphProperty(input.sop);
                if(!confirmed||!['entity','attribute','direction'].every(role=>confirmed[role]===input[role]))
                    return noResult('The provided reading does not establish this relation request.','invalid');
            }
            const value=await graphStore.lookup(input,{signal});
            if(value.status==='ambiguous')return ambiguous(value,input);
            if(value.status==='invalid')return noResult('The graph selector is invalid.','invalid',value);
            if(value.status==='not-found')return noResult('The source snapshot does not establish that relation.','not-found',value);
            const summary=describe(value,input.attribute,input.entity);
            const revision=value.citations[0].sourceRevision;
            const facts=value.complete?[{
                concept:'recorded-graph-property',input,entity:value.entity.id,predicate:value.relation.id,direction:value.direction,
                objects:value.values.map(entry=>entry.id),summary,sourceRevision:revision
            },...value.citations.map(citation=>({concept:'wikidata5m-source-edge',subject:citation.subject,predicate:citation.predicate,
                object:citation.object,sourceRow:citation.row,sourceRevision:citation.sourceRevision}))]:undefined;
            return result(value,summary,{status:value.status,epistemic:'observed',evidence:value.citations,facts});
        }
    })
];

export function groundGraphCatalogProperty(sop,{text,syntax}={}) {
    const reading=readGraphProperty(sop);
    if(!reading||typeof text!=='string'||text.length>600)return null;
    const input={sop,text,syntax:Array.isArray(syntax)?syntax.join('\n'):syntax??''};
    return {status:'grounded',reference:true,intent:namedCatalogIntent,
        requestText:namedCatalogRequest(input,reading),evidence:{originalSemanticGoal:sop}};
}

export const graphCatalogTools=[semanticTool({
    name:'knowledge.offer-graph-source-property',kind:'read',family:'knowledge',cost:2,
    description:'Establish a fully scoped recorded property from the local directed graph snapshot.',
    nativeParameters:true,continueOnMiss:true,
    inputFields:[field('sop','string'),field('text','string'),field('syntax','string')],
    parameters:[field('entity','string'),field('field','string')],
    observedFacts:[propertyEffect,...graphTools[0].observedFacts.filter(fact=>fact.concept==='wikidata5m-source-edge')],
    async run(input,context) {
        if(input.catalogChoice!==undefined||input.sourceId!==undefined||
            !groundGraphCatalogProperty(input.sop,input))return noResult('The source query is not an unqualified readable relation.','not-found');
        const reading=readGraphProperty(input.sop);
        const {entity,field}=context.parameters??{};
        if(reading.entity!==entity||reading.attribute!==field)
            return noResult('The semantic subject or property differs from the requested relation.','invalid');
        const value=await context.graphStore?.lookup(reading,{signal:context.signal});
        if(!value||value.status==='not-found')return noResult('The graph snapshot did not establish the relation.','not-found',value);
        if(value.status==='ambiguous')return ambiguous(value,{entity,attribute:field},'not-found');
        if(value.status==='invalid')return noResult('The graph selector is invalid.','invalid',value);
        const summary=describe(value,field,entity);
        const citation=value.citations[0];
        const selector={record:citation.id,name:entity,profile:'wikidata5m',source:citation.source,
            revision:citation.sourceRevision,predicate:value.relation.id,entity:value.entity.id};
        const facts=value.complete?[propertyObservation(input,entity,{selector,field,summary,citation,citations:value.citations}),
            ...value.citations.map(row=>({concept:'wikidata5m-source-edge',subject:row.subject,predicate:row.predicate,
                object:row.object,sourceRow:row.row,sourceRevision:row.sourceRevision}))]:undefined;
        return result(value,summary,{status:value.status,epistemic:'observed',evidence:value.citations,facts});
    }
})];
