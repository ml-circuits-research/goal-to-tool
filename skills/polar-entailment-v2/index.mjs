import {createPolarEntailment} from '../polar-entailment/index.mjs';
export {createReadingSource} from '../evidence-qa/reading-source.mjs';
export {openDeberta} from './model.mjs';

export function createGeneralPolarReader({readingSource,model,threshold=1,mode='three'}={}){
    if(!['one','three','opposed'].includes(mode)||typeof model?.classify!=='function')
        throw TypeError('Expected a bounded general NLI reader');
    const scopedModel={async classify(texts,claim,options){
        const selected=texts.slice(0,mode==='one'?1:3);
        const scores=await model.classify(selected,claim,options);
        if(mode==='opposed'){
            const negated=await model.classify(selected,'It is not the case that '+claim[0].toLowerCase()+claim.slice(1),options);
            for(const [i,score] of scores.entries()){
                if(!score||!negated[i]){scores[i]=null;continue;}
                scores[i]={
                    entailment:Math.min(score.entailment,negated[i].contradiction),
                    contradiction:Math.min(score.contradiction,negated[i].entailment),
                    neutral:Math.max(score.neutral,negated[i].neutral)
                };
            }
        }
        return [...scores,...texts.slice(selected.length).map(()=>null)];
    }};
    return createPolarEntailment({readingSource,model:scopedModel,threshold,
        mode:mode==='one'?'top-one':'rerank'});
}
