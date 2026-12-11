import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {compileQueryRoles,composedPropertyIntent,lowerCompositionalQuery,readCompositionalQuery} from '../compositional-query/index.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {acceptedReads} from './relational-strategy.mjs';
import {graphNumber} from './format.mjs';

const identityInput={criteria:'Record'};
const relationInput={criteria:'Record',subject:'Record',field:'string'};
const candidate='composed-identity-candidates';
const identity='composed-query-identity';
const relation='composed-relation-identity';
const relationCandidates='composed-relation-candidates';
const verified='verified-composed-property';
const miss=()=>result({},'The graph did not establish this query binding.',{status:'not-found',epistemic:'summary'});
const key=(hashes,id)=>({source:'wikidata5m',graph:hashes.graph,aliases:hashes.aliases,id});
const hasIdentity=(subject,hashes)=>subject?.source==='wikidata5m'&&subject.graph===hashes.graph&&
    subject.aliases===hashes.aliases&&graphNumber(subject.id,'Q')!==null;
const conceptConstraint=criteria=>criteria.pending.length===1&&criteria.pending[0].role==='concept'&&
    criteria.pending[0].kind==='string'?criteria.pending[0].value:null;
const proper=(criteria,node)=>node&&criteria.selector===node.selector;
const emitter=(concept,args,output,value,citations,context={})=>result({[output]:value},context.summary??'Read from the graph snapshot.',{
    epistemic:context.epistemic??'observed',evidence:citations,facts:[{concept,...args,[output]:value}],
});
function capability(name,concept,inputs,parameters,output,handler) {
    return semanticTool({name,description:'Read scoped evidence from the source graph.',kind:'read',family:'knowledge',
        parameterOnly:true,nativeParameters:true,continueOnMiss:true,inputFields:[],
        parameters:Object.entries(inputs).map(([role,type])=>field(role,type)),outputs:[field(output,'Record')],
        observedFacts:[{concept,required:true,parameters,outputs:{[output]:output},
            fields:{...Object.fromEntries(Object.keys(parameters).map(role=>[role,inputs[role]])),[output]:'Record'}}],run:handler});
}

export function createGraphCompositionalStrategy({rolesText,nativeText,sourceText,contractText}){
    const roles=compileQueryRoles(rolesText);
    // Source metadata owns the classification relation. The provider does not choose one.
    const declarations=parseSop(sourceText).wires;
    if(declarations.length!==1||declarations[0].type!=='graph-composition.source'||
        Object.keys(declarations[0]).length!==3||graphNumber(declarations[0].classification,'P')===null)
        throw Error('Expected a graph classification relation declaration');
    const classification=declarations[0].classification;
    const verifyCriteria=criteria=>{
        if(typeof criteria?.originalSemanticGoal!=='string')return null;
        const ir=readCompositionalQuery(criteria.originalSemanticGoal,{roles});
        const node=ir?.nodes.find(row=>row.id===criteria.node);
        if(!node)return null;
        if(criteria.label!==undefined)return node.anchor?.label===criteria.label&&criteria.pending?.length===0?node:null;
        if(!proper(criteria,node)||stableKey(criteria.pending)!==stableKey(node.pending))return null;
        return node;
    };
    const sourceEvidence=(read,subject,hashes)=>{
        if(!['ok','partial'].includes(read.status)||read.entity?.id!==subject.id||graphNumber(read.relation?.id,'P')===null||
            !read.citations?.length||read.citations.some(row=>row.sourceRevision!==hashes.graph||row.subject!==subject.id||
                row.predicate!==read.relation.id||typeof row.url!=='string'||!row.url.startsWith('https://')||
                typeof row.id!=='string'||!Number.isSafeInteger(row.row)||row.row<1)||
            read.values.some(value=>!read.citations.some(row=>row.object===value.id)))return null;
        return read.citations;
    };
    const tools=[
        capability('graph.collect-query-identities',candidate,identityInput,{criteria:'criteria'},'candidates',
            async ({criteria},{graphStore,signal})=>{
                const node=verifyCriteria(criteria), label=criteria?.label??(node?.operation==='identity'?node.selector:null);
                if(!node||!label)return miss();
                const hits=await graphStore.inspectEntityAliases(label,{signal});
                const hashes=graphStore.snapshot.hashes;
                if(hits.status!=='ok'||!hits.candidates.length||hits.candidates.some(row=>
                    graphNumber(row.record.id,'Q')===null||row.evidence?.entity!==row.record.id||
                    ![hashes.aliases,hashes.graph].includes(row.evidence.sourceRevision)))return miss();
                const value={rows:hits.candidates.map(row=>({identity:key(hashes,row.record.id),label:row.evidence.alias??label})),
                    truncated:hits.truncated};
                return emitter(candidate,{criteria},'candidates',value,hits.candidates.map(row=>row.evidence),
                    {epistemic:'candidate'});
            }),
        capability('graph.establish-query-identity',identity,{...identityInput,candidates:'Record'},{criteria:'criteria'},'identity',
            async ({criteria,candidates},{graphStore,signal})=>{
                if(!verifyCriteria(criteria)||candidates.truncated||candidates.rows?.length!==1)return miss();
                const label=criteria.label??criteria.selector;
                const found=await graphStore.resolveEntity(label,{signal});
                const hashes=graphStore.snapshot.hashes;
                const subject=candidates.rows[0].identity;
                if(found.status!=='ok'||found.record.id!==subject?.id||!hasIdentity(subject,hashes))return miss();
                const citations=[found.evidence];
                if(criteria.pending.length){
                    const required=conceptConstraint(criteria);
                    if(!required)return miss();
                    const type=await graphStore.resolveEntity(required,{signal});
                    const checked=await graphStore.lookup({entity:subject.id,attribute:classification},{signal});
                    const evidence=sourceEvidence(checked,subject,hashes);
                    if(type.status!=='ok'||checked.status!=='ok'||!evidence||
                        !checked.values.some(value=>value.id===type.record.id))return miss();
                    citations.push(type.evidence,...evidence.filter(row=>row.object===type.record.id));
                }
                return emitter(identity,{criteria},'identity',subject,citations);
            }),
        capability('graph.collect-composed-relations',relationCandidates,relationInput,
            {subject:'subject',field:'field',criteria:'criteria'},'candidates',
            async (args,{graphStore,signal})=>{
                const {subject,field,criteria}=args;
                const node=verifyCriteria(criteria),hashes=graphStore.snapshot.hashes;
                if(node?.operation!=='property'||node.selector!==field||!hasIdentity(subject,hashes))return miss();
                const read=await graphStore.lookup({entity:subject.id,attribute:field},{signal});
                const citations=sourceEvidence(read,subject,hashes);
                if(!citations)return miss();
                const rows=read.values.map(row=>({identity:key(hashes,row.id),label:row.aliases[0]??row.id}));
                return emitter(relationCandidates,args,'candidates',{rows,truncated:!read.complete,citations},citations,
                    {epistemic:'candidate'});
            }),
        ...[relation,verified].map((concept,index)=>capability(index?'graph.read-composed-property':'graph.bind-composed-relation',
            concept,{...relationInput,candidates:'Record'},{subject:'subject',field:'field',criteria:'criteria'},index?'answer':'identity',
            async ({candidates,...args},{graphStore,signal})=>{
                const {subject,field,criteria}=args;
                const node=verifyCriteria(criteria),hashes=graphStore.snapshot.hashes;
                if(node?.operation!=='property'||node.selector!==field||node.pending.length||
                    !hasIdentity(subject,hashes)||candidates.truncated||!candidates.rows?.length||
                    !index&&candidates.rows.length!==1)return miss();
                const read=await graphStore.lookup({entity:subject.id,attribute:field},{signal});
                const citations=sourceEvidence(read,subject,hashes);
                if(read.status!=='ok'||!read.complete||!citations||
                    stableKey(candidates.rows.map(row=>row.identity))!==stableKey(read.values.map(row=>key(hashes,row.id))))return miss();
                if(!index)return emitter(concept,args,'identity',key(hashes,read.values[0].id),citations);
                const values=read.values.map(row=>({identity:key(hashes,row.id),label:row.aliases[0]??row.id}));
                const summary='The graph records “'+field+'” as '+new Intl.ListFormat('en').format(values.map(row=>row.label))+'.';
                return emitter(concept,args,'answer',{values,citations},citations,{summary});
            })),
    ];
    const catalogText=nativeText+'\n'+contractText;
    function readResult(response,{catalog}){
        const run=response?.result;
        const [task]=parseSop(response.effectiveRequestText??'').wires;
        if(task?.concept!==composedPropertyIntent||!run?.history)return null;
        const objective=run.assessments?.at(-1)?.objective;
        const reads=acceptedReads(run,catalog);
        function witnessed(concept,select){
            return reads.flatMap(({receipt,facts})=>facts.filter(fact=>fact.concept===concept&&select(fact,receipt)&&
                run.history.some(row=>row.source===receipt.tool&&row.active&&stableKey(row.fact)===stableKey(fact)))
                .map(fact=>({fact,receipt})));
        }
        const wanted=objective?.trace?.find(row=>row.kind==='want'&&row.parent==='task'&&row.concept===verified)?.pattern;
        const support=new Set(objective?.trace?.filter(row=>row.kind==='query').flatMap(row=>row.support??[])??[]);
        const trustedSteps=[identity,relation].flatMap(concept=>witnessed(concept,(fact,receipt)=>
            receipt.status==='ok'&&receipt.epistemic==='observed'&&receipt.complete&&
            stableKey(unboxData(fact.identity))===stableKey(receipt.value?.identity)&&
            run.history.some(row=>support.has(row.id)&&stableKey(row.fact)===stableKey(fact))));
        const citations=rows=>[...new Map(rows.filter(row=>typeof row?.id==='string'&&
            typeof row.url==='string'&&row.url.startsWith('https://')).map(row=>[row.id,row])).values()];
        const progress=citations(trustedSteps.flatMap(row=>row.receipt.evidence));
        if(response.status==='solved'){
            const [final]=witnessed(verified,(fact,receipt)=>wanted&&receipt.status==='ok'&&receipt.complete&&
                receipt.epistemic==='observed'&&matchRecord(wanted,fact)&&
                stableKey(unboxData(fact.answer))===stableKey(receipt.value?.answer)&&
                stableKey(receipt.value.answer.citations)===stableKey(receipt.evidence));
            return final?{observation:{...final.receipt,value:{...final.receipt.value.answer,
                citations:citations([...progress,...final.receipt.evidence])}}}:
                {presentation:'The source proof did not establish a verified property result.'};
        }
        if(!['blocked','budget','tool_stopped','needs_input'].includes(response.status))return null;
        const pending=objective?.goal??wanted;
        const pendingCandidate=pending?.concept===identity?candidate:relationCandidates;
        const rows=witnessed(pendingCandidate,(fact,receipt)=>pending&&
            stableKey(fact.criteria)===stableKey(pending.criteria)&&
            (pendingCandidate===candidate||pending.field===fact.field&&stableKey(pending.subject)===stableKey(fact.subject))&&
            receipt.status==='ok'&&receipt.epistemic==='candidate'&&
            stableKey(unboxData(fact.candidates))===stableKey(receipt.value?.candidates));
        const candidates=rows.at(-1)?.receipt;
        const entries=candidates?.value.candidates.rows??[];
        const examples=entries.map(row=>row.label+' ('+row.identity.id+')');
        const proven=trustedSteps.slice(-3).map(({fact})=>{
            const value=unboxData(fact.identity);
            return 'The graph established '+(fact.field?'“'+fact.field+'” as ':'an intermediate identity ') +value.id+'.';
        });
        if(examples.length)proven.push('The graph returned '+new Intl.ListFormat('en').format(examples)+
            ' as possible matches'+(candidates.value.candidates.truncated?', with further matches possible.':'.'));
        const criteria=unboxData(pending?.criteria);
        const rolesToCheck=criteria?.pending?.map(slot=>slot.role).filter(Boolean)??[];
        proven.push(rolesToCheck.length?'The requested result remains open. The source did not establish the '+new Intl.ListFormat('en').format(rolesToCheck)+' criteria.':
            'The graph did not establish the remaining query binding.');
        const evidence=citations([...progress,...(candidates?.evidence??[]).map(row=>({...row,candidateEvidence:true}))]);
        return {openGoal:evidence.length>0,presentation:proven.join(' '),citations:evidence};
    }
    return {tools,catalogText,readResult,project(sop){
        const ir=readCompositionalQuery(sop,{roles});
        if(!ir)return null;
        const root=ir.nodes.find(node=>node.id===ir.root);
        const anchor=ir.nodes.find(node=>node.id===root.anchor?.node);
        if(!anchor||anchor.operation==='identity'&&!anchor.pending.length&&!root.pending.length)return null;
        const requestText=lowerCompositionalQuery(ir);
        return requestText?{status:'grounded',reference:true,intent:composedPropertyIntent,requestText,
            evidence:{originalSemanticGoal:sop,queryGraph:ir}}:null;
    }};
}
