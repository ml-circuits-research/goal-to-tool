import {field,result} from '../../tools/default/reasoning-common.mjs';
import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';
import {proposeDialogueEvidence} from './index.mjs';
import model from './weights.mjs';

export function createDialogueEvidenceTool({strategy='lexical-history'}={}) {
  if(!['lexical','lexical-history','learned'].includes(strategy))
    throw new RangeError('Unknown dialogue evidence ranking strategy');
  return Object.freeze({
  name:'knowledge.propose-dialogue-evidence',
  family:'knowledge',
  kind:'read',
  inputFields:[field('sourceId','string'),field('question','string')],
  sample:{sourceId:'user-passage:sha256:local',question:'Where did she go?'},
  description:'Rank original sentences from a selected passage as candidate evidence for a follow-up.',
  semantics:'The result contains possible source sentences. It establishes no proposition or yes/no answer.',
  async run(input,{readingSource,priorUserQuestions,signal}={}){
    signal?.throwIfAborted();
    const source=selectedReadingSource(readingSource,input?.sourceId);
    if(!source)return result({},'The selected reading passage is unavailable.',{status:'not-found',epistemic:'summary'});
    // The caller resolves actual earlier requests in this exact source scope.
    const history=typeof priorUserQuestions==='function' ? await priorUserQuestions(source.id) : [];
    signal?.throwIfAborted();
    if(selectedReadingSource(readingSource,source.id)!==source)
      return result({},'The selected reading passage changed.',{status:'not-found',epistemic:'summary'});
    const candidates=proposeDialogueEvidence({question:input.question,text:source.text,sourceId:source.id,
      priorQuestions:history,weights:model.full,strategy});
    if(!candidates.length)return result({},'There were no eligible source sentences for the request.',
      {status:'not-found',epistemic:'summary'});
    return result({sourceId:source.id,candidates},'Ranked candidate evidence from the selected passage.',
      {epistemic:'candidate',evidence:candidates.map(({sourceId:id,start,end})=>({id,start,end}))});
  }
  });
}

export const dialogueEvidenceTool = createDialogueEvidenceTool();
