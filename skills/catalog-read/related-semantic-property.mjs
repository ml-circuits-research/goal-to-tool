import {parseSop} from '../../lib/sop.mjs';
import {observationChecked} from '../../lib/execution-protocol.mjs';
import {data,matchRecord,stableKey,unboxData} from '../../lib/terms.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {answerFactualQuery} from '../factual/index.mjs';
import {readPropertyGoal,readRelatedPropertyScope} from '../property-goal/index.mjs';
import {evidenceTools,extractTool,searchTool} from '../evidence-qa/index.mjs';
import {publicQuestion,verifyTool} from '../evidence-qa/ground.mjs';
import {readYearSpan} from './date-span.mjs';
import {verifyPassageIdentity} from './passage-identity.mjs';
import {requiresSemanticEffect,verifiedSemanticProperty} from './property-evidence.mjs';

const retrieved='semantic-property-passage-candidates';
const proposed='semantic-property-proposed-span';
const observed='semantic-property-context';
const inputFields=['sop','text','syntax'].map(name=>field(name,'string'));
const base=name=>evidenceTools.find(tool=>tool.name===name);
const need=(concept,as)=>({concept,as,inputRole:'input',valueRole:'value'});
const miss=()=>result({},'These passages did not supply relevant source evidence.',
    {status:'not-found',epistemic:'summary'});
const eligible=input=>{
    if(Object.keys(input).some(key=>!['sop','text','syntax'].includes(key))||!publicQuestion(input))return null;
    const goal=readPropertyGoal(input.sop);
    return goal&&!goal.alternativeAttribute&&requiresSemanticEffect(goal)?goal:null;
};
function intermediate(name,implementation,concept,prerequisites=[]){
    return {name,description:implementation.description,inputFields,family:'knowledge',kind:'read',continueOnMiss:true,prerequisites,
        outputs:[field('candidateData','Record')],
        observedFacts:[{concept,inputRole:'input',fields:{input:'Record',value:'Record'},outputs:{value:'candidateData'},required:true}],
        async run(input,context){
            if(!eligible(input))return miss();
            const response=await implementation.run(input,context);
            return response.status==='ok'?{...response,facts:[{concept,input,value:response.value}]}:miss();
        }};
}
const contextEffect={concept:observed,required:true,inputRole:'input',parameters:{entity:'entity',field:'field'},
    fields:{input:'Record',entity:'string',field:'string',candidate:'Record'},outputs:{candidate:'candidate'}};
const candidatePorts=[field('entity','string'),field('field','string')];
export const relatedSemanticPropertyTools=[
    {name:'public-scope.read-related-factual-values',description:'Cite a packaged observation while leaving an unproved semantic relation open.',
        cost:1,inputFields,family:'knowledge',kind:'read',nativeParameters:true,continueOnMiss:true,
        parameters:candidatePorts,outputs:[field('candidate','Record')],observedFacts:[contextEffect],
        async run(input,{factualStore,signal,parameters}){
            const requested=readPropertyGoal(input?.sop);
            const {entity,field}=parameters;
            if(!requested||requested.entity!==entity||requested.attribute!==field||
                !readRelatedPropertyScope(requested))return miss();
            const found=await answerFactualQuery(input.sop,{store:factualStore,signal});
            if(found.status!=='partial'||found.epistemic!=='candidate'||!found.value?.values?.length)return miss();
            const citations=await Promise.all(found.value.values.map(async row=>({
                ...await factualStore.describeSource?.(row.source),id:row.id,source:row.source,title:row.source,observedAt:row.observedAt
            })));
            if(citations.some(row=>typeof row.id!=='string'||typeof row.url!=='string'||!row.url.startsWith('https://')))return miss();
            const candidate={values:found.value.values,citations,pending:found.value.pending};
            return result(candidate,found.summary,{epistemic:'candidate',evidence:citations,
                facts:[{concept:observed,input,entity,field,candidate}]});
        },
    },
    intermediate('public-scope.find-sources',base(searchTool),retrieved),
    intermediate('public-scope.propose-span',base(extractTool),proposed,[need(retrieved,'retrieval')]),
    {name:'public-scope.check-related-evidence',description:'Attribute a relevant public source span without asserting a scoped property.',
        inputFields,family:'knowledge',kind:'read',nativeParameters:true,continueOnMiss:true,
        parameters:candidatePorts,outputs:[field('candidate','Record')],
        prerequisites:[need(retrieved,'retrieval'),need(proposed,'proposal')],
        observedFacts:[contextEffect],
        async run(input,context){
            const request=eligible(input);
            const {entity,field}=context.parameters;
            if(!request||request.entity!==entity||request.attribute!==field)return miss();
            const proposal=context.evidence?.proposal;
            const passage=context.evidence?.retrieval?.passages?.find(row=>row.id===proposal?.passageId);
            const identity=passage?.sourceType!=='user'&&verifyPassageIdentity(passage,request.rawEntity);
            if(!identity||typeof proposal.answer!=='string'||proposal.answer.length>240||
                ['time','year'].includes(request.requestedRole)&&!readYearSpan(proposal.answer))return miss();
            const checked=await base(verifyTool).run(input,context);
            if(checked.status!=='ok'||checked.value.citations?.length!==1)return miss();
            const [citation]=checked.value.citations;
            if(typeof citation.url!=='string'||!citation.url.startsWith('https://'))return miss();
            const candidate={quote:checked.value.answer,citation,identity,requestedRole:request.requestedRole};
            return result(candidate,'The matched source contains “'+candidate.quote+'”. The requested property and scope remain open.',
                {epistemic:'candidate',evidence:[citation],facts:[{concept:observed,input,entity,field,candidate}]});
        }
    }
];

export function readRelatedSemanticProperty(response,{catalog}={}){
    const run=response?.result;
    if(!catalog||!run||response.status!==run.status||!['blocked','budget','tool_stopped'].includes(run.status))return null;
    const wanted=run.assessments?.at(-1)?.objective?.trace?.find(row=>row.kind==='want'&&row.parent==='task'&&
        row.concept===verifiedSemanticProperty&&row.pattern)?.pattern;
    if(!wanted)return null;
    let events;
    try{events=parseSop(run.traceText).wires.filter(row=>row.type==='agent.event'&&row.kind==='observed'&&row.outcome==='ok');}
    catch{return null;}
    for(const {tool,operation,text} of [...run.observations].reverse()){
        if(!events.some(row=>row.operation===operation&&row.tool===tool))continue;
        const contract=catalog.tools.find(row=>row.name===tool&&row.kind==='read'&&
            row.outcomes.get('ok')?.observe.some(entry=>entry.pattern.concept===observed));
        const calls=run.calls.filter(row=>row.tool===tool&&row.operation===operation);
        if(!contract||calls.length!==1)continue;
        let observation;
        try{
            const args=Object.fromEntries(Object.entries(calls[0].args).map(([key,value])=>[key,data(value)]));
            ({observation}=observationChecked(text,{...calls[0],args,tool:contract},catalog));
        }catch{continue;}
        const fact=observation.facts.find(row=>row.concept===observed);
        const receipt=observation.facts.find(row=>row.concept==='cognition-result');
        if(!fact||receipt?.epistemic!=='candidate'||!matchRecord({...wanted,concept:observed},fact)||
            !run.history?.some(row=>row.active&&row.source===tool&&stableKey(row.fact)===stableKey(fact)))continue;
        const candidate=unboxData(fact.candidate);
        if(Array.isArray(candidate?.values)&&candidate.values.length&&candidate.values.length===candidate.citations?.length&&
            stableKey(candidate)===stableKey(unboxData(receipt.value))&&
            stableKey(candidate.citations)===stableKey(unboxData(receipt.evidence))&&
            candidate.values.every((row,index)=>row.id===candidate.citations[index]?.id&&row.source===candidate.citations[index]?.source&&
                typeof candidate.citations[index]?.url==='string'&&candidate.citations[index].url.startsWith('https://')))
            return {openGoal:true,presentation:receipt.summary,citations:candidate.citations};
        const {citation,quote}=candidate;
        if(stableKey(candidate)!==stableKey(unboxData(receipt.value))||
            stableKey([citation])!==stableKey(unboxData(receipt.evidence))||
            typeof quote!=='string'||citation?.text?.slice(citation.start,citation.end)!==quote||
            typeof citation.url!=='string'||!citation.url.startsWith('https://'))continue;
        return {openGoal:true,presentation:receipt.summary,citations:[citation]};
    }
    return null;
}
