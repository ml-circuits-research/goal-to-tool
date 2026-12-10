import {extractTool,searchTool,evidenceTools} from '../evidence-qa/index.mjs';
import {publicQuestion,verifyTool} from '../evidence-qa/ground.mjs';
import {checkPassageRelation,hasNativePassageFieldSupport} from '../evidence-qa/relation-verification.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {catalogName} from './store.mjs';
import {propertyEffect,propertyObservation} from './property-evidence.mjs';

const retrieved='property-source-candidates';
const proposed='property-span-candidate';
const inputFields=['sop','text','syntax'].map(name=>field(name,'string'));
const observation=concept=>({concept,fields:{input:'Record',value:'Record'},inputRole:'input',parameters:{value:'value'},required:true});
const needs=(concept,as)=>({concept,as,inputRole:'input',valueRole:'value'});
const base=name=>evidenceTools.find(tool=>tool.name===name);
const stop=()=>result({reason:'unverified-source-property'},'The passages did not establish the requested property for that subject.',
    {status:'not-found',epistemic:'summary'});
const publicInput=(input,reader)=>{
    if(input.sourceId!==undefined||input.catalogChoice!==undefined||!publicQuestion(input))return null;
    const projected=reader?.project(input.sop,input.text);
    return projected&&!projected.scope&&hasNativePassageFieldSupport(projected.attribute)?projected:null;
};
const candidate=(source,name,concept,prerequisites=[])=>({
    name,description:source.description,inputFields,family:'knowledge',kind:'read',prerequisites,
    observedFacts:[observation(concept)],
    async run(input,context) {
        if(!publicInput(input,context.catalogFacts))return stop();
        const output=await source.run(input,context);
        return output.status==='ok'?{...output,facts:[{concept,input,value:output.value}]}:output;
    }
});

export const passagePropertyTools=[
    candidate(base(searchTool),'public-property.find-sources',retrieved),
    candidate(base(extractTool),'public-property.propose-span',proposed,[needs(retrieved,'retrieval')]),
    {
        name:'public-property.verify-span',description:'Verify the requested property and named owner in a bounded cited span.',
        kind:'read',family:'knowledge',inputFields,nativeParameters:true,
        parameters:[field('entity','string'),field('field','string')],
        prerequisites:[needs(retrieved,'retrieval'),needs(proposed,'proposal')],
        observedFacts:[propertyEffect],continueOnMiss:true,
        async run(input,context) {
            const projected=publicInput(input,context.catalogFacts);
            const {entity,field}=context.parameters??{};
            if(!projected||projected.entity!==entity||projected.attribute!==field)return stop();
            const proposal=context.evidence?.proposal;
            const matches=context.evidence?.retrieval?.passages?.filter(row=>
                typeof row.title==='string'&&catalogName(row.title)===catalogName(entity));
            if(matches?.length!==1||matches[0].id!==proposal?.passageId)return stop();
            const [passage]=matches;
            const relation=checkPassageRelation(input,passage,proposal,{requireOwner:true,owner:entity,field});
            if(relation.status!=='supported')return stop();
            const output=await base(verifyTool).run(input,context);
            if(output.status!=='ok'||!output.complete||output.epistemic!=='observed')return output;
            const [citation]=output.value.citations;
            if(!citation||citation.sourceType==='user'||citation.id!==passage.id)return stop();
            const selector={source:citation.source,revision:citation.sourceRevision??'',record:citation.id,
                name:entity,profile:'public-passage'};
            return {...output,facts:[propertyObservation(input,entity,{selector,field,summary:output.summary,citation,
                textValue:output.value.answer})]};
        }
    }
];
