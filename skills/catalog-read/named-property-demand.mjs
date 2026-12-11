import {normalizeKey} from '../factual/keys.mjs';
import {unresolvedRelation} from '../property-hypotheses/meaning.mjs';
import {readPropertyGoal,readRelatedPropertyScope} from '../property-goal/index.mjs';

/** The structural inputs admitted for the common named and semantic property goals. */
export function readNamedPropertyDemand(sop,{relatedOnly=false,allowOpenRelations=false}={}){
    const reading=readPropertyGoal(sop);
    const related=readRelatedPropertyScope(reading);
    if(reading&&(!reading.alternativeAttribute||related)){
        if(relatedOnly&&!related)return null;
        return {kind:'property',entity:reading.entity,attribute:reading.attribute,reading};
    }
    const demand=allowOpenRelations&&unresolvedRelation(sop);
    if(!demand)return null;
    const entity=normalizeKey(demand.subject),attribute=normalizeKey(demand.relation);
    return entity&&attribute?{kind:'open-relation',entity,attribute,demand}:null;
}
