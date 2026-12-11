import {extractTool,searchTool,evidenceTools} from '../evidence-qa/index.mjs';
import {publicQuestion,verifyTool} from '../evidence-qa/ground.mjs';
import {checkPassageRelation,hasNativePassageFieldSupport} from '../evidence-qa/relation-verification.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {verifyPassageIdentity} from './passage-identity.mjs';
import {readYearSpan} from './date-span.mjs';
import {propertyEffect,propertyObservation} from './property-evidence.mjs';

const retrieved='property-source-candidates';
const proposed='property-span-candidate';
const inputFields=['sop','text','syntax'].map(name=>field(name,'string'));
const observation=concept=>({concept,fields:{input:'Record',value:'Record'},inputRole:'input',parameters:{value:'value'},required:true});
const needs=(concept,as)=>({concept,as,inputRole:'input',valueRole:'value'});
const base=name=>evidenceTools.find(tool=>tool.name===name);
const stop=(reason='unverified-source-property',obligation)=>result({reason,...(obligation&&{obligation})},'The passages did not establish the requested property for that subject.',
    {status:'not-found',epistemic:'summary'});
const publicInput=(input,reader)=>{
    if(input.sourceId!==undefined||input.catalogChoice!==undefined||!publicQuestion(input))return null;
    const projected=reader?.project(input.sop,input.text);
    return projected&&!projected.scope&&hasNativePassageFieldSupport(projected.attribute)?projected:null;
};
const candidate=(source,name,concept,prerequisites=[])=>({
    name,description:source.description,inputFields,family:'knowledge',kind:'read',prerequisites,continueOnMiss:true,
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
            const verified=verifyPublicPropertySpan({input,entity,field,proposal,passages:context.evidence?.retrieval?.passages});
            if(!verified.ok)return stop(verified.reason,verified.obligation);
            const output=await base(verifyTool).run(input,context);
            if(output.status!=='ok'||!output.complete||output.epistemic!=='observed')return output;
            return {...output,summary:verified.effect.summary,facts:[propertyObservation(input,entity,verified.effect)]};
        }
    }
];

export function verifyPublicPropertySpan({input,entity,field,proposal,passages}) {
    const obligation={entity,field,passageId:proposal?.passageId};
    const matches=passages?.flatMap(passage=>{
        if(passage?.sourceType==='user'||typeof passage?.source!=='string'||!passage.source||
            typeof passage.url!=='string'||!passage.url.startsWith('https://'))return [];
        const identity=verifyPassageIdentity(passage,entity);
        return identity?[{passage,identity}]:[];
    });
    if(matches?.length!==1||matches[0].passage.id!==proposal?.passageId)
        return {ok:false,reason:'unverified-source-identity',obligation};
    const [{passage,identity}]=matches;
    const {answer,start,end}=proposal;
    if(typeof answer!=='string'||!answer||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||
        start<0||end<=start||end>passage.text.length||passage.text.slice(start,end)!==answer)
        return {ok:false,reason:'invalid-span-evidence',obligation};
    const relation=checkPassageRelation(input,passage,proposal,{requireOwner:true,owner:identity.title,field});
    if(relation.status!=='supported')return {ok:false,reason:relation.status,obligation};
    const {id,title,url,source,text,sourceRevision,license,licenseUrl,contributorsUrl}=passage;
    const citation={id,title,url,source,text,start,end,...(sourceRevision&&{sourceRevision}),...(license&&{license}),
        ...(licenseUrl&&{licenseUrl}),...(contributorsUrl&&{contributorsUrl})};
    const selector={source:citation.source,revision:citation.sourceRevision??'',record:citation.id,
        name:entity,profile:'public-passage',identity};
    const date=field==='birth_year'?readYearSpan(answer):null;
    if(date)selector.precision=date.precision;
    const yearRequested=date?.precision==='day'&&/\b(?:(?:what|which) year|birth year|year of birth)\b/iu.test(input.text);
    return {ok:true,answer,effect:{selector,field,summary:yearRequested?String(date.year):answer,citation,
        ...(date?{numericValue:date.year}:{textValue:answer})}};
}
