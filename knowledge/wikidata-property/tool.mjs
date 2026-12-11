import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';

const concept='source-property-candidates';
export const propertyVocabularyTools=[semanticTool({
    name:'knowledge.find-property-descriptions',kind:'read',family:'knowledge',
    description:'Find source-attributed property metadata candidates for a supplied lexical criterion.',
    parameterOnly:true,nativeParameters:true,continueOnMiss:true,inputFields:[],
    parameters:[field('criterion','string')],outputs:[field('candidates','Record')],
    observedFacts:[{concept,required:true,parameters:{criterion:'criterion'},outputs:{candidates:'candidates'},
        fields:{criterion:'string',candidates:'Record'}}],
    async run({criterion},{propertyVocabulary,signal}){
        const found=propertyVocabulary?.search(criterion,{limit:6,signal});
        if(!found?.candidates.length)return result({},'No matching property description was found within this index.',
            {status:'not-found',epistemic:'summary'});
        const evidence=[...new Map(found.candidates.flatMap(row=>[
            ...Object.values(row.notes).flat().map(note=>note.citation),...row.matches.map(match=>match.citation),
        ]).map(citation=>[citation.id,citation])).values()].slice(0,48);
        const shown=found.candidates.map(row=>(row.notes.label[0]?.value??row.id)+' ('+row.id+')');
        const summary='Property descriptions to inspect include '+new Intl.ListFormat('en').format(shown)+
            '. The matches are lexical candidates for further checking.';
        return result({candidates:found},summary,{epistemic:'candidate',evidence,
            facts:[{concept,criterion,candidates:found}]});
    },
})];
