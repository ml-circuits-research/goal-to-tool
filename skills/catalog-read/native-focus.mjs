import {unresolvedRelation} from '../property-hypotheses/meaning.mjs';
import {normalizeKey} from '../factual/keys.mjs';
import {readPropertyGoal,readRelatedPropertyScope} from '../property-goal/index.mjs';
import {createValueWriter,emitSemantic} from '../../lib/values.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {cognitiveResult} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {catalogName} from './store.mjs';
import {attestedProperty} from './attested-tools.mjs';
import {sourceRecordFacts} from './facts.mjs';
import {propertyEffect,propertyObservation,requiresSemanticEffect,semanticPropertyEffect,verifiedProperty as accepted,verifiedSemanticProperty} from './property-evidence.mjs';

const concept='answer.focused-source-field';
export const namedCatalogIntent='answer.named-source-field';
export const semanticPropertyIntent='answer.semantic-source-property';
export const focusedCatalogIntent=concept;
const tool='knowledge.read-focused-source-field';
const reference=id=>({$ref:id});

export const namedCatalogTool={
    name:'knowledge.read-named-source-field',kind:'read',family:'knowledge',nativeParameters:true,
    parameters:[field('entity','string'),field('field','string')],
    description:'Read the named record and field from an explicitly grounded typed public catalog request.',
    inputFields:[...['sop','text','syntax'].map(name=>field(name,'string')),field('catalogChoice','string',false)],
    observedFacts:[...sourceRecordFacts,propertyEffect,{...semanticPropertyEffect,provide:false,outcomes:[]}],
    continueOnMiss:true,
    async run(input,{catalogFacts,signal,parameters}={}) {
        const output=await catalogFacts?.read(input,{signal,native:true,expected:parameters});
        if(output?.status==='ok') {
            const effect=output.facts.find(row=>row.concept==='source-field');
            return {...output,facts:[...output.facts,propertyObservation(input,parameters.entity,effect)]};
        }
        return output??result({reason:'catalog-field-unavailable'},'The typed catalog did not establish this record field.',
            {status:'not-found',epistemic:'summary'});
    }
};
export function namedCatalogRequest(input,{entity,attribute},target=namedCatalogIntent) {
    const writer=createValueWriter('named');
    return emitSemantic([{id:reference('task'),type:'semantic-goal.task',concept:target,agent:'assistant',
        theme:writer.lower('theme',input),topic:writer.lower('topic',entity),property:writer.lower('property',attribute)},
    ...writer.wires]);
}

/** Lower the same named-property goal for every installed source provider. */
export function projectNamedProperty(sop,{text,syntax,relatedOnly=false,allowOpenRelations=false}={}) {
    if(typeof text!=='string'||text.length>600)return null;
    const reading=readPropertyGoal(sop);
    const input={sop,text,syntax:Array.isArray(syntax)?syntax.join('\n'):syntax??''};
    const related=readRelatedPropertyScope(reading);
    if(!reading||reading.alternativeAttribute&&!related){
        const demand=allowOpenRelations&&unresolvedRelation(sop);
        if(!demand)return null;
        const projected={entity:normalizeKey(demand.subject),attribute:normalizeKey(demand.relation)};
        if(!projected.entity||!projected.attribute)return null;
        return {status:'grounded',reference:true,intent:semanticPropertyIntent,
            requestText:namedCatalogRequest(input,projected,semanticPropertyIntent),
            evidence:{originalSemanticGoal:sop,semanticPattern:{anchorRole:demand.anchorRole,
                requestedRole:demand.answerRole,obligations:demand.pending}}};
    }
    if(relatedOnly&&!related)return null;
    const intent=requiresSemanticEffect(reading)?semanticPropertyIntent:namedCatalogIntent;
    const {evidence,requestedRole,obligations}=reading;
    return {status:'grounded',reference:true,intent,requestText:namedCatalogRequest(input,reading,intent),
        evidence:{originalSemanticGoal:sop,semanticPattern:{...evidence,requestedRole,obligations}}};
}

export const focusedCatalogTool={
    name:tool,kind:'read',family:'knowledge',nativeParameters:true,
    description:'Read a declared field from the exact verified source record held in the current public catalog focus.',
    parameters:[field('field','string'),field('turn','integer')],
    observedFacts:sourceRecordFacts.map(effect=>effect.concept==='source-field'
        ? {...effect,inputRole:'selector',parameters:{field:'field',turn:'turn'},required:true,provide:true}
        : {...effect,provide:false}),
    inputFields:['source','revision','record','name','profile'].map(name=>field(name,'string')),
    async run(input,{catalogFacts,parameters,signal}={}) {
        return await catalogFacts?.readFocused(input,parameters?.field,{signal,turn:parameters?.turn})??
            result({reason:'unavailable-focused-field'},'That source record does not establish the requested field.',
                {status:'not-found',epistemic:'summary'});
    }
};

export function focusedCatalogRequest({name,attribute,profile,turn,previousField}) {
    const writer=createValueWriter('focused');
    return emitSemantic([
        {id:reference('task'),type:'semantic-goal.task',concept,agent:'assistant',theme:reference('focus'),
            property:writer.lower('property',attribute),time:turn},
        {id:reference('focus'),type:'semantic-goal.query',concept:'source-focus',topic:writer.lower('topic',catalogName(name)),time:turn-1,
            ...(profile&&{source:writer.lower('source',profile)}),
            ...(previousField&&{property:writer.lower('property',previousField)})},
        ...writer.wires
    ]);
}

export function declareFocusedCatalog(compiled,source=compiled.catalogGoalText) {
    if(!source)return compiled;
    const rows=[...parseSop(compiled.catalogText).wires,...parseSop(source).wires,
        ...parseSop(compiled.catalogAttestationText??'').wires];
    return {...compiled,catalogGoalText:source,catalogText:serializeCircuit(rows)};
}

// The visible answer is drawn from the single active fact proved by the root goal.
export function readCatalogGoalResult(response) {
    const run=response?.result;
    if(response?.status!=='solved'||!run?.history) return null;
    const root=run.assessments?.at(-1)?.objective?.trace?.find(row=>
        row.kind==='want'&&row.parent==='task'&&row.state==='supported'&&
        [accepted,verifiedSemanticProperty,'source-field',attestedProperty].includes(row.concept)&&row.support?.length===1);
    if(!root)return null;
    const item=run.history.find(row=>row.active&&row.id===root.support[0]);
    if(!item||!root.pattern||!matchRecord(root.pattern,item.fact,new Map()))return null;
    const {summary,citation}=item.fact, source=unboxData(citation);
    if(typeof summary!=='string'||source?.id!==unboxData(item.fact.selector)?.record||
        typeof source.url!=='string'||!source.url.startsWith('https://'))return null;
    const citationSet=item.fact.citations===undefined?[source]:unboxData(item.fact.citations);
    if(!Array.isArray(citationSet)||!citationSet.length||stableKey(citationSet[0])!==stableKey(source)||
        citationSet.some(row=>!row?.id||typeof row.url!=='string'||!row.url.startsWith('https://')))return null;
    const receipt=cognitiveResult(run,item.source);
    if(receipt?.status==='ok'&&receipt.complete&&receipt.epistemic==='observed'&&
        receipt.summary===summary&&stableKey(receipt.value?.citations)===stableKey(citationSet))return receipt;
    return {summary,value:{citations:citationSet},epistemic:'observed'};
}
