import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {demandForProperty} from './meaning.mjs';

export const candidateFact='ranked-source-relation-hypothesis';
export const subjectBlocker='scoped-relation-subject-blocker';
export const outcomeFact='scoped-relation-probe-outcome';
export const valueFact='observed-relation-hypothesis-values';
const standard={family:'knowledge',kind:'read',parameterOnly:true,nativeParameters:true,
    continueOnMiss:true,inputFields:[]};
const scopeFields={input:'Record',entity:'string',field:'string'};
const scopePorts={input:'request',entity:'entity',field:'field'};
const scopeInput=[field('request','Record'),field('entity','string'),field('field','string')];
const candidateFields={...scopeFields,backend:'string',ordinal:'integer',secondary:'boolean',hypothesis:'Record'};
const traceResultFields={...scopeFields,probe:'Record'};
const text=value=>typeof value==='string'&&value.trim()&&value.length<=240;
const citation=row=>text(row?.id)&&typeof row.url==='string'&&row.url.startsWith('https://');
const knownOutcomes=new Set(['related-values','unconfirmed-mapping','unsupported-mapping','ambiguous-identity','identity-not-found',
    'scoped-source-miss','cutoff','source-unavailable']);
const dedupe=items=>[...new Map(items.map(row=>[row.id,row])).values()];
const notFound=()=>result({},'No eligible relation hypothesis is available.',{status:'not-found',epistemic:'summary'});

export function createMetadataHypothesisTool({openIndex,backends}){
    const names=new Set();
    for(const backend of backends){
        if(!text(backend.scope)||typeof backend.capabilities!=='function'||names.has(backend.scope))
            throw new TypeError('Expected distinct source capability registries');
        names.add(backend.scope);
    }
    return semanticTool({...standard,name:'knowledge.rank-relation-hypotheses',
        description:'Propose at most two source predicate and direction hypotheses from checked semantic roles.',
        cost:1,parameters:scopeInput,
        observedFacts:[
            {concept:candidateFact,fields:candidateFields,parameters:scopePorts,required:false},
            {concept:outcomeFact,fields:traceResultFields,parameters:scopePorts,provide:false,required:false},
        ],
        async run({request,entity,field},context){
            const {signal}=context;
            const bound={input:request,entity,field};
            const demand=demandForProperty(bound);
            if(!demand||!backends.length)return notFound();
            const choices=await Promise.all(backends.map(async backend=>({
                backend:backend.scope,...await backend.capabilities({signal})})));
            const eligible=choices.flatMap(backend=>(backend.predicates??[]).flatMap(predicate=>
                predicate.directions.map(direction=>({...predicate,direction,backend:backend.backend,revision:backend.revision}))));
            const publishEmpty=(reason,summary)=>{
                const probe={reason,scope:'metadata',originalSemanticGoal:demand.originalSemanticGoal};
                return result({probe},summary,{epistemic:'observed',facts:[{concept:outcomeFact,...bound,probe}]});
            };
            if(!eligible.length)return publishEmpty('source-unavailable','No installed source reports a compatible predicate inventory.');
            const index=await openIndex({signal});
            if(!index)return publishEmpty('source-unavailable','The property metadata index is unavailable.');
            const {candidates:ranked,disposition}=await index.search(demand,eligible,{limit:2,signal});
            if(!ranked.length)return publishEmpty(disposition??'unconfirmed-mapping',
                'The bounded metadata search did not establish an available predicate mapping.');
            if(ranked.length>2||ranked.some(row=>!eligible.some(cap=>cap.backend===row.backend&&
                cap.revision===row.revision&&cap.predicate===row.predicate&&cap.direction===row.direction)))
                throw Error('Metadata index returned a candidate outside installed capabilities');
            const evidence=dedupe(ranked.flatMap(row=>row.evidence));
            return result({ranked},'Source metadata suggests unverified relation interpretations.',{epistemic:'candidate',evidence,
                facts:ranked.map((hypothesis,index)=>({concept:candidateFact,...bound,backend:hypothesis.backend,ordinal:index+1,secondary:index>0,hypothesis}))});
        },
    });
}

export function createRelationHypothesisReader({scope,name,read,inputs=[],requires=[]}){
    if(!text(scope)||!text(name)||typeof read!=='function')throw TypeError('Expected a scoped relation reader');
    return semanticTool({...standard,name,cost:1,description:'Read exact source rows for one unverified relation interpretation.',
        parameters:[...scopeInput,field('ordinal','integer'),field('hypothesis','Record'),...inputs],
        parameterNeeds:[{concept:candidateFact,constants:{backend:scope},
            parameters:{...scopePorts,ordinal:'ordinal',hypothesis:'hypothesis'}},...requires],
        outputs:[field('probe','Record')],
        observedFacts:[
            {concept:valueFact,fields:traceResultFields,parameters:scopePorts,outputs:{probe:'probe'}},
            {concept:outcomeFact,fields:traceResultFields,parameters:scopePorts,outputs:{probe:'probe'},
                provide:false,required:true},
            {concept:subjectBlocker,fields:{...scopeFields,backend:'string'},parameters:scopePorts,
                constants:{backend:scope},provide:false,required:false},
        ],
        async run({request,entity,field,ordinal,hypothesis,...inputs},context){
            const {signal}=context;
            const bound={input:request,entity,field};
            const demand=demandForProperty(bound);
            if(!demand||!Number.isInteger(ordinal)||ordinal<1||ordinal>2||
                hypothesis?.backend!==scope||!text(hypothesis.predicate)||!text(hypothesis.revision)||
                !text(hypothesis.label)||!['forward','reverse'].includes(hypothesis.direction)||
                !Array.isArray(hypothesis.evidence)||!hypothesis.evidence.length||!hypothesis.evidence.every(citation))return notFound();
            const checked=await read({demand,hypothesis,signal,context,inputs,entity});
            if(!knownOutcomes.has(checked?.reason)||!Array.isArray(checked.evidence)||!checked.evidence.every(citation))
                throw Error('Malformed source hypothesis observation');
            const values=checked.values??[];
            if(!Array.isArray(values)||values.length>8||values.some(row=>!text(row?.id)||!text(row.label)))
                throw Error('Malformed source hypothesis values');
            const related=['related-values','cutoff'].includes(checked.reason)&&values.length>0;
            if(related&&(!checked.evidence.length||!text(checked.subject?.id)||!text(checked.subject.label)))
                throw Error('Missing source hypothesis witness');
            const evidence=dedupe([...hypothesis.evidence,...checked.evidence]);
            const probe={...checked,ordinal,hypothesis,evidence};
            const blocked=['ambiguous-identity','identity-not-found'].includes(checked.reason);
            return result({probe},'Observed the scoped outcome of one unverified relation interpretation.',{epistemic:'observed',
                evidence,facts:[{concept:outcomeFact,...bound,probe},...(related?[{concept:valueFact,...bound,probe}]:[]),
                    ...(blocked?[{concept:subjectBlocker,...bound,backend:scope}]:[])]});
        },
    });
}

export function hypothesisReaderPolicy({tool,scope}){
    const owner=tool.name.replaceAll(/[^A-Za-z0-9_]/gu,'_');
    return '@'+owner+'_secondary kb.pattern concept="'+candidateFact+'" input=?request entity=?entity field=?field ordinal=?ordinal secondary=true\n'+
        '@'+owner+'_second_cost policy.penalty tool=$tool_'+owner+' amount=0.25 when=$'+owner+'_secondary purpose=query\n'+
        '@'+owner+'_subject kb.pattern concept="'+subjectBlocker+'" input=?request entity=?entity field=?field backend='+JSON.stringify(scope)+'\n'+
        '@'+owner+'_subject_block policy.forbid tool=$tool_'+owner+' when=$'+owner+'_subject purpose=query\n';
}
