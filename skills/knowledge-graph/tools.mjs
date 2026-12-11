import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {projectNamedProperty} from '../catalog-read/native-focus.mjs';
import {propertyEffect,propertyObservation,requiresSemanticEffect,semanticPropertyEffect,verifiedSemanticProperty,verifiedProperty} from '../catalog-read/property-evidence.mjs';
import {normalizeAlias} from './format.mjs';
import {readPropertyGoal} from '../property-goal/index.mjs';

const intent='answer.recorded-graph-property';
const noResult=(message,status,value={})=>result(value,message,{status,epistemic:'summary'});
const inputFields=[field('entity','string'),field('attribute','string'),field('direction','string',false),
    field('sop','string',false),field('limit','integer',false)];

function confirmedGraphGoal(sop) {
    const reading=readPropertyGoal(sop);
    // The graph asserts resource links. It cannot verify a literal date or qualify its scope.
    if(!reading||reading.alternativeAttribute||reading.obligations.length||['time','year'].includes(reading.requestedRole))return null;
    return reading;
}
export function readGraphProperty(sop) {
    const reading=confirmedGraphGoal(sop);
    return reading?{entity:reading.entity,attribute:reading.attribute,direction:'forward',sop}:null;
}
export function groundGraphProperty(sop) {
    const selector=readGraphProperty(sop);
    return selector?{status:'grounded',intent,requestText:cognitiveRequest(intent,selector),evidence:{originalSemanticGoal:sop}}:
        {status:'unmatched'};
}

const exactLabel=record=>record.aliases.length?record.aliases[0]+' ('+record.id+')':record.id;
function clarifyingLabel({id,aliases},requested) {
    const label=aliases.find(alias=>normalizeAlias(alias)!==normalizeAlias(requested))??aliases[0];
    return label?'“'+label+'” ('+id+')':id;
}
function ambiguous(value,{entity,attribute},status = 'invalid') {
    const alternatives=(choices,requested)=>new Intl.ListFormat('en',{type:'disjunction'})
        .format(choices.slice(0,4).map(record=>clarifyingLabel(record,requested)));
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

export function groundGraphCatalogProperty(sop,evidence) {
    const checked=confirmedGraphGoal(sop);
    return checked&&!requiresSemanticEffect(checked)?projectNamedProperty(sop,evidence):null;
}

const refinements=[['graphEntity','entity','entityChoices'],['graphRelation','relation','relationChoices']];
const ambiguityEffect=binding=>({concept:'observed-input-ambiguity',inputRole:'input',provide:false,outcomes:['not-found'],
    constants:{binding},fields:{input:'Record',binding:'string',label:'string',options:'Records'}});
function refinableAmbiguity(value,input,request) {
    const ambiguity=ambiguous(value,request,'not-found');
    if(!value.graph||!value.aliases)return ambiguity;
    const facts=refinements.flatMap(([binding,role,choices])=>{
        const records=value[choices].slice(0,4);
        if(records.length<2)return [];
        const requested=role==='entity'?request.entity:request.attribute;
        return [{concept:'observed-input-ambiguity',input,binding,label:(role==='entity'?'entity':'relation')+' for “'+requested+'”',
            options:records.map(record=>({id:record.id,label:clarifyingLabel(record,requested),value:{
                id:record.id,graph:value.graph,aliases:value.aliases}}))}];
    });
    return {...ambiguity,facts};
}
function sourceSelection(input) {
    const values=refinements.filter(([binding])=>Object.hasOwn(input,binding))
        .map(([binding,role])=>[role,input[binding]]);
    if(!values.length)return undefined;
    const first=values[0][1];
    if(!first||values.some(([,item])=>!item||Object.keys(item).length!==3||typeof item.id!=='string'||
        item.graph!==first.graph||item.aliases!==first.aliases))return null;
    return {graph:first.graph,aliases:first.aliases,...Object.fromEntries(values.map(([role,item])=>[role,item.id]))};
}

export const graphCatalogTools=[semanticTool({
    name:'knowledge.offer-graph-source-property',kind:'read',family:'knowledge',cost:2,
    description:'Establish a fully scoped recorded property from the local directed graph snapshot.',
    nativeParameters:true,continueOnMiss:true,
    inputFields:[field('sop','string'),field('text','string'),field('syntax','string'),
        ...refinements.map(([binding])=>field(binding,'Record',false))],
    parameters:[field('entity','string'),field('field','string')],
    observedFacts:[{...propertyEffect,required:false},semanticPropertyEffect,...refinements.map(([binding])=>ambiguityEffect(binding)),...graphTools[0].observedFacts.filter(fact=>fact.concept==='wikidata5m-source-edge').map(fact=>({...fact,outcomes:['ok','partial']}))],
    async run(input,context) {
        const checked=confirmedGraphGoal(input.sop);
        if(input.catalogChoice!==undefined||input.sourceId!==undefined||!checked)
            return noResult('The graph cannot establish the original semantic property and its scope.','not-found');
        const reading={entity:checked.entity,attribute:checked.attribute,direction:'forward',sop:input.sop};
        const {entity,field}=context.parameters??{};
        if(reading.entity!==entity||reading.attribute!==field)
            return noResult('The semantic subject or property differs from the requested relation.','invalid');
        const selection=sourceSelection(input);
        if(selection===null)return noResult('The selected identities disagree about source revision.','not-found');
        const value=await context.graphStore?.lookup(reading,{signal:context.signal,selection});
        if(!value||value.status==='not-found')return noResult('The graph snapshot did not establish the relation.','not-found',value);
        if(value.status==='ambiguous')return refinableAmbiguity(value,input,{entity,attribute:field});
        if(value.status==='invalid')return noResult('The graph selector is invalid.','invalid',value);
        const observedEdges=value.citations.map(citation=>({concept:'wikidata5m-source-edge',subject:citation.subject,predicate:citation.predicate,
            object:citation.object,sourceRow:citation.row,sourceRevision:citation.sourceRevision}));
        const scoped=requiresSemanticEffect(checked);
        const summary=describe(value,field,entity);
        if(scoped&&(!value.complete||new Set(value.values.map(row=>row.id)).size!==1))
            return result(value,summary+' The snapshot does not establish one requested identity.',
                {status:'partial',epistemic:'summary',evidence:value.citations,facts:observedEdges});
        const citation=value.citations[0];
        const selector={record:citation.id,name:entity,profile:'wikidata5m',source:citation.source,
            revision:citation.sourceRevision,predicate:value.relation.id,entity:value.entity.id};
        const facts=value.complete?[propertyObservation(input,entity,{selector,field,summary,citation,citations:value.citations},
            scoped?verifiedSemanticProperty:verifiedProperty),...observedEdges]:observedEdges;
        return result(value,summary,{status:value.status,epistemic:'observed',evidence:value.citations,facts});
    }
})];
