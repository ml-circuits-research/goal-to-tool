import {declareMissingObligationFacts} from './contracts.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {compileObligationVocabulary,projectTypedObligation} from './projection.mjs';
import {operators} from './operators.mjs';
import {presentTypedObligation} from './presentation.mjs';

export function createTypedObligationStrategy({vocabularyText,typesText,goalsText,source,revision,getScope}){
    const vocabulary=compileObligationVocabulary(vocabularyText);
    return Object.freeze({tools:operators,catalogText:typesText+'\n'+goalsText,declareMissingObligationFacts,
        present:presentTypedObligation,
        project:sop=>projectTypedObligation(sop,{vocabulary,...(getScope?getScope():{source,revision})})});
}

export function compileTypedObligationCatalog(definitions,strategy){
    const compiled=buildToolCatalog(definitions);
    return {...compiled,catalogText:compiled.catalogText+declareMissingObligationFacts(definitions)+strategy.catalogText};
}

export {createObligationSource} from './source.mjs';
