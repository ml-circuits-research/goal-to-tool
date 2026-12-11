import {parseSop} from '../../lib/sop.mjs';
import {matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {acceptedReads} from './receipts.mjs';
import {lowerNestedRelation,nestedEvidence,nestedIdentity,presentNestedRelation,readNestedRelation} from './nested-investigation.mjs';
import {compileQueryRoles,composedEntityIntent,composedPropertyIntent,countedClassIntent,countedRelationIntent,
    lowerCompositionalQuery,readCompositionalQuery} from './index.mjs';
import {cardinalityTools,closedClassCount,closedCount,recordedClassCount,recordedCount,relationSet,classDecisions,scopeProof} from './cardinality.mjs';

const candidate='composed-identity-candidates';
const identity='composed-query-identity';
const relation='composed-relation-identity';
const verified='verified-composed-property';
const relationCandidates='composed-relation-candidates';
const describedIdentity='composed-described-identity';
const describedVerified='verified-described-entity';
const describedCandidates='composed-described-candidates';
const describedChecked='composed-described-checked';

function readCardinalityResult(response,{catalog,task,run,presentPartial}){
    const filtered=task.concept===countedClassIntent;
    const terminal=filtered?closedClassCount:closedCount;
    const recorded=filtered?recordedClassCount:recordedCount;
    const objective=run.assessments?.at(-1)?.objective;
    const wanted=objective?.trace?.find(row=>row.kind==='want'&&row.parent==='task'&&row.concept===terminal)?.pattern;
    const unverified={openGoal:true,presentation:'The observations did not verify the requested count.'};
    if(!wanted)return response.status==='solved'?unverified:null;
    const anchor={subject:wanted.subject,field:wanted.field,criteria:wanted.criteria};
    if(filtered)anchor.classSelector=wanted.classSelector;
    const receipts=acceptedReads(run,catalog,{kinds:['read','pure']});
    function active(concept,pattern,out,epistemic){
        return receipts.flatMap(({facts,receipt})=>facts.filter(fact=>fact.concept===concept&&matchRecord(pattern,fact)&&
            receipt.complete&&receipt.status==='ok'&&receipt.epistemic===epistemic&&
            stableKey(unboxData(fact[out]))===stableKey(receipt.value?.[out])&&
            run.history.some(row=>row.source===receipt.tool&&row.active&&stableKey(row.fact)===stableKey(fact)))
            .map(fact=>({fact,receipt}))).at(-1)?.receipt;
    }
    const {classSelector:_,...base}=anchor;
    const rows=active(relationSet,base,'collection','observed');
    const collection=rows?.value.collection;
    const classProof=filtered?active(classDecisions,anchor,'decisions','observed'):null;
    const sourceConfirmed=collection&&stableKey(rows.evidence)===stableKey(collection.evidence);
    const countEvidence=sourceConfirmed&&(!filtered||classProof);
    if(response.status==='solved'){
        const verified=active(terminal,wanted,'verified','entailed');
        const scope=active(scopeProof,base,'scope','observed');
        if(verified&&scope&&countEvidence&&Number.isSafeInteger(verified.value.count)&&
            verified.value.count===verified.value.verified.count&&
            stableKey(scope.evidence)===stableKey(scope.value.scope.evidence)&&
            stableKey(verified.evidence)===stableKey(verified.value.verified.citations))
            return {observation:{...verified,value:verified.value.verified}};
        return unverified;
    }
    if(!['blocked','budget','tool_stopped','needs_input'].includes(response.status))return null;
    const criteria=unboxData(wanted.criteria);
    const openRoles=[...new Set([...(criteria?.pending??[]),...(criteria?.criterion?.frameSlots??[]),
        ...(criteria?.criterion?.count?.slots??[])].filter(slot=>slot.state!=='bound').map(slot=>slot.role))];
    const unresolved='The full scope of the requested count remains open.'+(openRoles.length?
        ' The recorded evidence does not establish '+new Intl.ListFormat('en').format(openRoles)+' for this count.':'');
    const counted=active(recorded,anchor,'answer','entailed');
    if(countEvidence&&counted&&counted.value.count===counted.value.answer.count&&stableKey(counted.evidence)===stableKey(counted.value.answer.citations)&&
        (counted.value.count>0||counted.value.answer.complete)){
        return {openGoal:true,presentation:counted.summary+' '+unresolved,
            citations:counted.evidence};
    }
    if(!sourceConfirmed||!Array.isArray(collection.values))return presentPartial(response,{catalog,wanted});
    const labels=collection.values.slice(0,5).filter(value=>typeof value?.key==='string')
        .map(value=>value.label??value.key);
    if(!labels.length)return null;
    return {openGoal:true,presentation:collection.source+' records related examples including '+
        new Intl.ListFormat('en').format(labels)+'. '+unresolved,
        citations:rows.evidence.slice(0,8).map(row=>({...row,candidateEvidence:true}))};
}

export function readCompositionalResult(response,{catalog,presentPartial=()=>null}){
    const run=response?.result;
    const [task]=parseSop(response.effectiveRequestText??'').wires;
    if(run?.history&&[countedRelationIntent,countedClassIntent].includes(task?.concept))
        return readCardinalityResult(response,{catalog,task,run,presentPartial});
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
    const terminalValues=presentPartial(response,{catalog,wanted,progress});
    if(terminalValues)return terminalValues;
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

export function createCompositionalStrategy({rolesText,identityText,nativeText,describedText,cardinalityText,nestedText,nestedIdentityText,presentPartial}){
    const roles=compileQueryRoles(rolesText);
    return {
        identityText,nativeText,describedText,cardinalityText,nestedText,nestedIdentityText,tools:cardinalityText?cardinalityTools:[],
        present:(response,context)=>(nestedText?presentNestedRelation(response,context):null)??
            readCompositionalResult(response,{...context,presentPartial}),
        project(sop,{catalog}={}){
            if(nestedText&&catalog?.facts.has(nestedEvidence)&&catalog.queryBindings.has(nestedIdentity)&&
                catalog.intents.has(composedPropertyIntent)){
                const nested=readNestedRelation(sop);
                if(nested&&!roles.frames.has(nested.relation)){
                    const requestText=lowerNestedRelation(nested);
                    if(requestText)return {status:'grounded',reference:true,intent:composedPropertyIntent,requestText,
                        evidence:{originalSemanticGoal:sop,nestedInvestigation:nested}};
                }
            }
            const ir=readCompositionalQuery(sop,{roles});
            if(!ir)return null;
            const root=ir.nodes.find(node=>node.id===ir.root);
            const anchor=ir.nodes.find(node=>node.id===root.anchor?.node);
            if(root.operation==='property'&&(!anchor||anchor.operation==='identity'&&!anchor.pending.length))
                return null;
            const intent=root.operation==='cardinality'?(root.criterion.count.className?countedClassIntent:countedRelationIntent):
                root.operation==='described'?composedEntityIntent:composedPropertyIntent;
            if(!catalog?.intents.has(intent))return null;
            const requestText=lowerCompositionalQuery(ir);
            return requestText?{status:'grounded',reference:true,intent,requestText,
                evidence:{originalSemanticGoal:sop,queryGraph:ir}}:null;
        },
    };
}
