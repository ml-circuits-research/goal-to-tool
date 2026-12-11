import {observationChecked} from '../../lib/execution-protocol.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {data as boxData,matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {decodeValueReference} from '../../lib/values.mjs';
import {compileQueryRoles,readCompositionalQuery} from '../compositional-query/index.mjs';
import {checkRdfCompositionNode,composedRdfValues} from './compositional.mjs';
import {displayRdfTerm} from './property.mjs';

const usableStatuses=new Set(['blocked','budget','tool_stopped']);
const citation=row=>typeof row?.id==='string'&&row.id.length>0&&typeof row.url==='string'&&row.url.startsWith('https://');
const distinct=rows=>[...new Map(rows.map(row=>[row.id,row])).values()];
const same=(left,right)=>stableKey(left)===stableKey(right);
const displayTerm=term=>Array.isArray(term)&&typeof term[1]==='string'?displayRdfTerm(term):null;

export function createRdfCompositionalPresenter({rolesText,open,manifest}){
    const roles=compileQueryRoles(rolesText);
    return function present(response,{catalog,wanted,progress=[]}={}){
        const run=response?.result;
        if(!catalog||!wanted||response.status!==run?.status||!usableStatuses.has(run.status)||
            !Array.isArray(run.calls)||!Array.isArray(run.observations)||!Array.isArray(run.history))return null;
        let criteria,events;
        try{
            const wires=parseSop(response.effectiveRequestText).wires;
            criteria=unboxData(decodeValueReference(wires[0]?.source,wires).value);
            events=parseSop(run.traceText).wires.filter(row=>row.type==='agent.event'&&row.kind==='observed');
        }catch{return null;}
        const objective=run.assessments?.at(-1)?.objective;
        const root=objective?.trace?.find(row=>row.kind==='want'&&row.parent==='task'&&
            row.state==='missing'&&same(row.pattern,wanted));
        const node=checkRdfCompositionNode(criteria,roles);
        const ir=node&&readCompositionalQuery(criteria.originalSemanticGoal,{roles});
        if(!root||!node||node.id!==ir?.root||node.selector!==wanted.field||!same(criteria,unboxData(wanted.criteria)))
            return null;
        if(wanted.classSelector!==undefined&&wanted.classSelector!==node.criterion?.count?.className)return null;
        const observed=new Map(events.map(row=>[row.operation,row]));
        if(observed.size!==events.length)return null;
        if(run.status==='tool_stopped'){
            const call=run.calls.at(-1), event=observed.get(call?.operation);
            const tool=catalog.tools.find(tool=>tool.name===call?.tool);
            const outcome=tool?.outcomes.get(event?.outcome);
            if(event?.tool!==call?.tool||!['not-found','partial'].includes(event?.outcome)||
                !['read','pure'].includes(tool?.kind)||outcome?.action!=='stop'||outcome.applied!=='none')return null;
        }
        const slots=[...node.pending,...(node.criterion?.frameSlots??[]),...(node.criterion?.count?.slots??[])]
            .filter(slot=>slot.state!=='bound');
        const unresolved=[...new Set([...slots.map(slot=>slot.role),
            ...(node.criterion?.count?.className?['class']:[])])];
        for(const call of [...run.calls].reverse()){
            const event=observed.get(call.operation);
            if(call.recoveryOf||event?.tool!==call.tool||event.outcome!=='not-found'||
                run.calls.filter(row=>row.operation===call.operation).length!==1)continue;
            const contract=catalog.tools.find(tool=>tool.name===call.tool);
            if(contract?.kind!=='read')continue;
            const records=run.observations.filter(row=>row.operation===call.operation);
            if(records.length!==1||records[0].tool!==call.tool)continue;
            let receipt,fact;
            try{
                const args=Object.fromEntries(Object.entries(call.args).map(([key,value])=>[key,boxData(value)]));
                const {observation}=observationChecked(records[0].text,{...call,args,tool:contract},catalog);
                const receipts=observation.facts.filter(row=>row.concept==='cognition-result'&&row.tool===call.tool);
                const values=observation.facts.filter(row=>row.concept===composedRdfValues);
                if(observation.outcome!=='not-found'||receipts.length!==1||values.length!==1)continue;
                [receipt]=receipts;
                [fact]=values;
            }catch{continue;}
            const {subject,field}=wanted;
            if(receipt.status!=='not-found'||receipt.complete||receipt.epistemic!=='summary'||
                !same(unboxData(receipt.input),call.args)||
                !matchRecord({concept:composedRdfValues,subject,field,criteria:wanted.criteria},fact)||
                !same(unboxData(fact.subject),call.args.subject)||!same(unboxData(fact.criteria),call.args.criteria)||
                fact.field!==call.args.field||!run.history.some(row=>row.active&&row.source===call.tool&&same(row.fact,fact)))continue;
            const value=unboxData(fact.values);
            if(!value||!same(value,unboxData(receipt.value)?.values)||!same(value.criteria,criteria)||
                !same(value.owner,call.args.owner)||value.owner?.manifestSha256!==manifest||
                !Array.isArray(value.rows)||!value.rows.length||value.rows.length>32||
                !Array.isArray(value.citations)||!same(value.citations,unboxData(receipt.evidence))||
                !['forward','reverse'].includes(value.direction))continue;
            let source;
            try{source=open();}catch{continue;}
            if(value.owner.release!==source.release||!same(value.scope,source.scopeEvidence))continue;
            if(!value.citations.every(citation))continue;
            const declared=new Map(value.citations.map(row=>[row.id,row]));
            if(declared.size!==value.citations.length)continue;
            const documents=new Map(source.componentDocuments().map(row=>[row.identity,row]));
            const checkedRowCitation=(row,predicate)=>{
                if(!citation(row)||!same(declared.get(row.id),row)||row.sourceField!==predicate)return false;
                const document=documents.get(row.recordId);
                return Boolean(document)&&document.digest===row.sourceRevision&&document.origin===row.url&&document.entry===row.entry&&
                    Number.isSafeInteger(row.ordinal)&&row.ordinal>0&&row.id===document.identity+':'+row.ordinal;
            };
            if(value.rows.some(row=>!row||row.predicate!==value.predicate||!checkedRowCitation(row.citation,value.predicate)||
                !Array.isArray(row.term)||!same(row.term,value.direction==='forward'?row.object:row.subject)||
                !Array.isArray(row.qualifiers)||typeof row.qualifiersComplete!=='boolean'||
                row.qualifiers.some(annotation=>!annotation||!checkedRowCitation(annotation.citation,annotation.predicate))))
                continue;
            const display=value.rows.filter(row=>displayTerm(row.term));
            if(!display.length)continue;
            const examples=[...new Set(display.map(row=>displayTerm(row.term)))];
            const qualifications=[...new Set(display.flatMap(row=>row.qualifiers.map(annotation=>displayTerm(annotation.object))).filter(Boolean))];
            const list=new Intl.ListFormat('en');
            const details=[
                ...(!value.complete?['The installed source did not establish a complete set of records.']:[]),
                ...(display.some(row=>!row.qualifiersComplete||row.qualifiers.length)?
                    [qualifications.length?'The records carry source qualifications, including '+list.format(qualifications.slice(0,5))+'.':
                        'The records carry source qualifications or incomplete annotation evidence.']:[]),
                ...(unresolved.length?['The source did not establish '+list.format(unresolved)+' for the requested result.']:[]),
            ];
            const terms=list.format(examples.slice(0,5));
            const presentation='The RDF source records '+terms+(examples.length>5?' among the values':'')+
                ' for “'+field+'”. '+[...details,'The requested result remains open.'].join(' ');
            return {openGoal:true,presentation,citations:distinct([...progress.filter(citation),...value.citations])};
        }
        return null;
    };
}
