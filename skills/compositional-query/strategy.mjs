import {parseSop} from '../../lib/sop.mjs';
import {matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {acceptedReads} from './receipts.mjs';
import {compileQueryRoles,composedEntityIntent,composedPropertyIntent,lowerCompositionalQuery,readCompositionalQuery} from './index.mjs';

const candidate='composed-identity-candidates';
const identity='composed-query-identity';
const relation='composed-relation-identity';
const verified='verified-composed-property';
const relationCandidates='composed-relation-candidates';
const describedIdentity='composed-described-identity';
const describedVerified='verified-described-entity';
const describedCandidates='composed-described-candidates';
const describedChecked='composed-described-checked';

export function readCompositionalResult(response,{catalog}){
    const run=response?.result;
    const [task]=parseSop(response.effectiveRequestText??'').wires;
    const terminal=task?.concept===composedEntityIntent?describedVerified:task?.concept===composedPropertyIntent?verified:null;
    if(!terminal||!run?.history)return null;
    const objective=run.assessments?.at(-1)?.objective;
    const reads=acceptedReads(run,catalog);
    function witnessed(concept,select){
        return reads.flatMap(({receipt,facts})=>facts.filter(fact=>fact.concept===concept&&select(fact,receipt)&&
            run.history.some(row=>row.source===receipt.tool&&row.active&&stableKey(row.fact)===stableKey(fact)))
            .map(fact=>({fact,receipt})));
    }
    const wanted=objective?.trace?.find(row=>row.kind==='want'&&row.parent==='task'&&row.concept===terminal)?.pattern;
    const support=new Set(objective?.trace?.filter(row=>row.kind==='query').flatMap(row=>row.support??[])??[]);
    const trustedSteps=[identity,relation,describedIdentity].flatMap(concept=>witnessed(concept,(fact,receipt)=>
        receipt.status==='ok'&&receipt.epistemic==='observed'&&receipt.complete&&
        stableKey(unboxData(fact.identity))===stableKey(receipt.value?.identity)&&
        run.history.some(row=>support.has(row.id)&&stableKey(row.fact)===stableKey(fact))));
    const citations=rows=>[...new Map(rows.filter(row=>typeof row?.id==='string'&&
        typeof row.url==='string'&&row.url.startsWith('https://')).map(row=>[row.id,row])).values()];
    const progress=citations(trustedSteps.flatMap(row=>row.receipt.evidence));
    if(response.status==='solved'){
        const [final]=witnessed(terminal,(fact,receipt)=>wanted&&receipt.status==='ok'&&receipt.complete&&
            receipt.epistemic==='observed'&&matchRecord(wanted,fact)&&
            stableKey(unboxData(fact.answer))===stableKey(receipt.value?.answer)&&
            stableKey(receipt.value.answer.citations)===stableKey(receipt.evidence));
        return final?{observation:{...final.receipt,value:{...final.receipt.value.answer,
            citations:citations([...progress,...final.receipt.evidence])}}}:
            {presentation:'The source proof did not establish a verified property result.'};
    }
    if(!['blocked','budget','tool_stopped','needs_input'].includes(response.status))return null;
    const pending=objective?.goal??wanted;
    const pendingCandidate=pending?.concept===identity?candidate:pending?.concept===describedIdentity||pending?.concept===describedVerified
        ?describedCandidates:relationCandidates;
    const fits=(fact,receipt)=>pending&&stableKey(fact.criteria)===stableKey(pending.criteria)&&
        (pendingCandidate===candidate||pending.field===fact.field&&stableKey(pending.subject)===stableKey(fact.subject))&&
        receipt.status==='ok';
    const candidates=witnessed(pendingCandidate,(fact,receipt)=>fits(fact,receipt)&&receipt.epistemic==='candidate'&&
        stableKey(unboxData(fact.candidates))===stableKey(receipt.value?.candidates)).at(-1)?.receipt;
    const checked=pendingCandidate===describedCandidates?witnessed(describedChecked,(fact,receipt)=>fits(fact,receipt)&&
        receipt.epistemic==='observed'&&stableKey(unboxData(fact.checked))===stableKey(receipt.value?.checked)&&
        stableKey(receipt.value.checked.citations)===stableKey(receipt.evidence)).at(-1)?.receipt:null;
    const explored=checked?.value.checked??candidates?.value.candidates;
    const entries=explored?.rows??[];
    const label=row=>row.label+' ('+row.identity.id+')';
    const classSupported=entries.filter(row=>row.classVerified).map(label);
    const examples=entries.filter(row=>!row.classVerified).map(label);
    const proven=trustedSteps.slice(-3).map(({fact})=>{
        const value=unboxData(fact.identity);
        return 'The source established '+(fact.field?'“'+fact.field+'” as ':'an intermediate identity ') +value.id+'.';
    });
    const criterion=unboxData(pending?.criteria)?.criterion;
    const negative=criterion?.frameSlots?.some(slot=>slot.role==='polarity'&&slot.value==='negative');
    if(classSupported.length)proven.push('The source records both the relation and class for '+
        new Intl.ListFormat('en').format(classSupported)+'.');
    if(examples.length)proven.push('The source returned '+new Intl.ListFormat('en').format(examples)+
        (negative?' as records of the positive relation':' as possible matches')+(explored.truncated?', with further matches possible.':'.'));
    const criteria=unboxData(pending?.criteria);
    const rolesToCheck=[...new Set([
        ...(criteria?.pending??[]).map(slot=>slot.role),
        ...(criteria?.criterion?.frameSlots??[]).filter(slot=>slot.state==='pending').map(slot=>slot.role),
        ...(criteria?.criterion?.className&&(!checked||explored.truncated||examples.length)?['class']:[]),
    ])];
    proven.push(rolesToCheck.length?'The requested result remains open. The source did not establish the '+new Intl.ListFormat('en').format(rolesToCheck)+' criteria.':
        explored?.truncated?'The source did not establish a complete result.':'The source did not establish the remaining query binding.');
    const evidence=citations([...progress,...((checked??candidates)?.evidence??[]).map(row=>({...row,candidateEvidence:true}))]);
    return {openGoal:evidence.length>0,presentation:proven.join(' '),citations:evidence};
}

export function createCompositionalStrategy({rolesText,identityText,nativeText,describedText}){
    const roles=compileQueryRoles(rolesText);
    return {
        identityText,nativeText,describedText,present:readCompositionalResult,
        project(sop,{catalog}={}){
            const ir=readCompositionalQuery(sop,{roles});
            if(!ir)return null;
            const root=ir.nodes.find(node=>node.id===ir.root);
            const anchor=ir.nodes.find(node=>node.id===root.anchor?.node);
            if(root.operation==='property'&&(!anchor||anchor.operation==='identity'&&!anchor.pending.length))
                return null;
            const intent=root.operation==='described'?composedEntityIntent:composedPropertyIntent;
            if(!catalog?.intents.has(intent))return null;
            const requestText=lowerCompositionalQuery(ir);
            return requestText?{status:'grounded',reference:true,intent,requestText,
                evidence:{originalSemanticGoal:sop,queryGraph:ir}}:null;
        },
    };
}
