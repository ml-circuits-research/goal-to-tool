import {compileMonthVocabulary,createCalendarNormalizer} from '../calendar-day/index.mjs';
import {declareMissingObligationFacts} from './contracts.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {compileObligationVocabulary,projectTypedObligation} from './projection.mjs';
import {operators} from './operators.mjs';
import {presentTypedObligation} from './presentation.mjs';

export function createTypedObligationStrategy({vocabularyText,typesText,goalsText,source,revision,getScope,calendarMonthsText,calendarQueryText}){
    const vocabulary=compileObligationVocabulary(vocabularyText);
    if((calendarMonthsText===undefined)!==(calendarQueryText===undefined))
        throw new TypeError('Calendar vocabulary and query declarations must be installed together');
    const calendarMonths=calendarMonthsText===undefined?undefined:compileMonthVocabulary(calendarMonthsText);
    const tools=calendarMonths?[...operators,createCalendarNormalizer(calendarMonths)]:operators;
    return Object.freeze({tools,catalogText:typesText+'\n'+goalsText+'\n'+(calendarQueryText??''),declareMissingObligationFacts,
        present:presentTypedObligation,
        project:sop=>projectTypedObligation(sop,{vocabulary,calendarMonths,...(getScope?getScope():{source,revision})})});
}

export function compileTypedObligationCatalog(definitions,strategy){
    const compiled=buildToolCatalog(definitions);
    return {...compiled,catalogText:compiled.catalogText+declareMissingObligationFacts(definitions)+strategy.catalogText};
}

export {createObligationSource} from './source.mjs';
