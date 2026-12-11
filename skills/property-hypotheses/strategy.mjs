import {stableKey,unboxData} from '../../lib/terms.mjs';
import {acceptedReads} from '../compositional-query/receipts.mjs';
import {demandForProperty} from './meaning.mjs';
import {verifiedProperty,verifiedSemanticProperty} from '../catalog-read/property-evidence.mjs';
import {createMetadataHypothesisTool,hypothesisReaderPolicy,outcomeFact,valueFact} from './tools.mjs';

const citation=row=>typeof row?.id==='string'&&typeof row.url==='string'&&row.url.startsWith('https://');
const sources=rows=>[...new Map(rows.filter(citation).map(row=>[row.id,row])).values()].slice(0,12);

function present(response,{catalog}){
    const run=response?.result;
    if(!run?.history||!['blocked','budget','tool_stopped'].includes(response.status))return null;
    const wanted=run.assessments.at(-1)?.objective?.goal;
    if(![verifiedProperty,verifiedSemanticProperty].includes(wanted?.concept))return null;
    const demand=demandForProperty({...wanted,input:unboxData(wanted.input)});
    if(!demand)return null;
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
        const rendering=hypothesis.direction==='forward'?
            subject.label+' has “'+hypothesis.label+'” values '+records:
            records+' have “'+hypothesis.label+'” value '+subject.label;
        const pending=[...new Set([...(demand?.pending??[]).map(row=>row.role),
            ...(demand?.answerClass?['requested class']:[]),...(demand?.asked==='count'?['requested count']:[])])];
        const limitation=' The mapping to the original requested relation remains unconfirmed.'+
            (pending.length?' The read did not establish '+new Intl.ListFormat('en').format(pending)+'.':'');
        const presentation='Under one interpretation, the source records that '+rendering+'.'+
            (proven.reason==='cutoff'?' Additional records may exist.':'')+limitation;
        return {openGoal:true,presentation,citations:sources(proven.evidence)};
    }
    const ambiguous=outcomes.find(row=>row.reason==='ambiguous-identity'&&row.options?.length);
    if(ambiguous){
        const labels=new Intl.ListFormat('en').format(ambiguous.options.map(row=>row.label+' ('+row.id+')'));
        return {openGoal:true,presentation:'I found several source identities for the named participant, including '+labels+
            '. Include a distinguishing name in your question.',citations:sources(ambiguous.evidence)};
    }
    const unresolved=outcomes.at(-1);
    if(unresolved){
        const details={
            'unconfirmed-mapping':'The source metadata did not establish how the requested roles map to a predicate.',
            'unsupported-mapping':'The bounded metadata search did not find a candidate that the installed source could read.',
            'identity-not-found':'The installed source did not identify the named participant.',
            'scoped-source-miss':'The installed source returned no rows for the candidate relation in that scope.',
            'source-unavailable':'The installed source did not make a compatible lookup available.',
            cutoff:'The bounded source investigation ended before establishing any matching values.',
        };
        return {openGoal:true,presentation:details[unresolved.reason]??'The candidate relation remains unconfirmed.',
            citations:sources(unresolved.evidence??[])};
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
