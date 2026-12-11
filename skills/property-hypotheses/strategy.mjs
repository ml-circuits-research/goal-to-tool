import {stableKey,unboxData} from '../../lib/terms.mjs';
import {acceptedReads} from '../compositional-query/receipts.mjs';
import {demandForProperty} from './meaning.mjs';
import {verifiedProperty,verifiedSemanticProperty} from '../catalog-read/property-evidence.mjs';
import {createMetadataHypothesisTool,hypothesisReaderPolicy,outcomeFact,valueFact} from './tools.mjs';

const citation=row=>typeof row?.id==='string'&&typeof row.url==='string'&&row.url.startsWith('https://');
const sources=rows=>[...new Map(rows.filter(citation).map(row=>[row.id,row])).values()].slice(0,12);
function witnessedSourceRelation(probe){
    const predicate=probe.sourcePredicate;
    const direction=probe.hypothesis?.direction;
    if(typeof predicate!=='string'||!['forward','reverse'].includes(direction))return null;
    const relation=probe.sourceRelation;
    const attested=relation?.predicate===predicate&&relation.direction===direction&&
        typeof relation.label==='string'&&relation.labelTerm?.[1]===relation.label&&
        Array.isArray(relation.citations)&&relation.citations.length&&
        relation.citations.every(row=>citation(row)&&probe.evidence.some(evidence=>stableKey(row)===stableKey(evidence)));
    return {display:attested?relation.label:predicate,direction,citations:attested?relation.citations:[]};
}


function present(response,{catalog}){
    const run=response?.result;
    if(!run?.history||!['blocked','budget','tool_stopped'].includes(response.status))return null;
    const wanted=run.assessments.at(-1)?.objective?.goal;
    if(![verifiedProperty,verifiedSemanticProperty].includes(wanted?.concept))return null;
    const demand=demandForProperty({...wanted,input:unboxData(wanted.input)});
    if(!demand)return null;
    const pending=[...new Set([...demand.pending.map(row=>row.role.replaceAll('-', '')),
        ...(demand.answerClass?['requested class']:[]),...(demand.asked==='count'?['requested count']:[])])];
    const limitation=pending.length?' The source did not establish '+new Intl.ListFormat('en').format(pending)+'.':'';
    const request='I checked the request about “'+demand.relation+'” for '+demand.subject+'.';
    const attempted=probe=>{
        const {hypothesis}=probe;
        const relation=witnessedSourceRelation(probe);
        const label=relation?.display??hypothesis?.label;
        return label&&['forward','reverse'].includes(hypothesis?.direction)?
            '“'+label+'” '+(hypothesis.direction==='forward'?'from '+demand.subject:'pointing to '+demand.subject):null;
    };
    const reads=acceptedReads(run,catalog);
    const active=concept=>reads.flatMap(({receipt,facts})=>facts.filter(fact=>
        fact.concept===concept&&stableKey(fact.input)===stableKey(wanted.input)&&
        fact.entity===wanted.entity&&fact.field===wanted.field&&
        receipt.status==='ok'&&receipt.complete&&receipt.epistemic==='observed'&&
        stableKey(unboxData(fact.probe))===stableKey(receipt.value?.probe)&&
        run.history.some(row=>row.active&&row.source===receipt.tool&&stableKey(row.fact)===stableKey(fact)))
        .map(fact=>unboxData(fact.probe)));
    const proven=active(valueFact)[0];
    const outcomes=active(outcomeFact);
    if(proven?.hypothesis&&proven.values?.length){
        const {hypothesis,subject}=proven;
        const records=new Intl.ListFormat('en').format(proven.values.slice(0,5).map(row=>row.label));
        const relation=witnessedSourceRelation(proven);
        const rendering=relation?(relation.direction==='forward'?
            '“'+relation.display+'” from '+subject.label+' to '+records:
            '“'+relation.display+'” from '+records+' to '+subject.label):
            hypothesis.direction==='forward'?
                subject.label+' has “'+hypothesis.label+'” values '+records:
                records+' have “'+hypothesis.label+'” value '+subject.label;
        const qualified=proven.values.some(value=>value.assertions?.some(row=>!row.qualifiersComplete||row.qualifiers.length));
        const introduction=relation?
            'The source records '+rendering+'. The retrieval cue “'+hypothesis.label+'” remains unconfirmed as a description of that relation.':
            'Under one interpretation, the source records that '+rendering+'.';
        const presentation=introduction+
            (qualified?' Some rows carry source qualifications or incomplete annotation evidence.':'')+
            (proven.reason==='cutoff'?' Additional records may exist.':'')+
            ' The mapping to the original requested relation remains unconfirmed.'+limitation;
        const evidence=relation?[...relation.citations,...proven.values.flatMap(value=>
            (value.assertions??[]).flatMap(row=>[row.citation,...row.qualifiers.map(annotation=>annotation.citation)])),...proven.evidence]:
            proven.evidence;
        return {openGoal:true,presentation,citations:sources(evidence)};
    }
    const ambiguous=outcomes.find(row=>row.reason==='ambiguous-identity'&&row.options?.length);
    if(ambiguous){
        const labels=new Intl.ListFormat('en').format(ambiguous.options.map(row=>row.label+' ('+row.id+')'));
        const relation=attempted(ambiguous);
        return {openGoal:true,presentation:request+' The source matched that name to '+labels+
            (ambiguous.truncated?', among other records.':'.')+
            (relation?' I could not check '+relation+' without resolving the record.':'')+limitation,
            citations:sources(ambiguous.evidence)};
    }
    const unresolved=outcomes.at(-1);
    if(unresolved){
        const details={
            'unconfirmed-mapping':'The source metadata did not establish how the requested roles map to a predicate.',
            'unsupported-mapping':'The bounded metadata search did not find a candidate that the installed source could read.',
            'identity-not-found':'The installed source did not identify the named participant.',
            'scoped-source-miss':'The source had no matching records for the candidate relations checked.',
            'source-unavailable':'The installed source did not make a compatible lookup available.',
            cutoff:unresolved.predicateCovered===false?
                'The installed evidence scope omits a component that records this predicate.':
                'The bounded source investigation ended before establishing any matching values.',
        };
        const checked=[...new Set(outcomes.filter(row=>row.reason==='scoped-source-miss').map(attempted).filter(Boolean))];
        const last=attempted(unresolved);
        const explanation=checked.length?' I found no records for '+new Intl.ListFormat('en').format(checked)+'.':
            last?' I considered '+last+' as a possible interpretation.':'';
        const outcome=unresolved.reason==='scoped-source-miss'&&checked.length?'':' '+
            (details[unresolved.reason]??'The candidate relation remains unconfirmed.');
        const sourceLabelCitations=witnessedSourceRelation(unresolved)?.citations??[];
        return {openGoal:true,presentation:request+explanation+outcome+limitation,
            citations:sources([...sourceLabelCitations,...unresolved.evidence??[]])};
    }
    return null;
}

export function createRelationHypothesisStrategy({catalogText,openIndex,backends}){
    if(typeof catalogText!=='string'||typeof openIndex!=='function'||!Array.isArray(backends)||!backends.length||
        backends.some(backend=>!backend.tool))
        throw new TypeError('Expected installed relation metadata and compatible read capabilities');
    const tools=[createMetadataHypothesisTool({openIndex,backends}),...backends.map(backend=>backend.tool)];
    return {tools,catalogText:catalogText+'\n'+backends.map(hypothesisReaderPolicy).join('\n'),
        present};
}
