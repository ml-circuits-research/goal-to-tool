import {createReadingSource,selectedReadingSource} from '../evidence-qa/reading-source.mjs';
import {anchoredClauses,lexicalRelation,parsePolar} from './language.mjs';
import {loadConversationReaderZip,relationConfidence} from './model.mjs';
export {createReadingSource,loadConversationReaderZip};

export function createConversationReader({readingSource,model,threshold=model?.threshold??.95,scorer}={}) {
  if (!Number.isFinite(threshold)||threshold<.5||threshold>1)
    throw new TypeError('Expected a finite relation confidence threshold');
  const score=scorer??(model
    ? (predicate,relation)=>relationConfidence(model,predicate,relation)
    : lexicalRelation);
  let prior;
  const reset=()=>{prior=undefined;};
  function answer({text,turn,sourceId}={}) {
    const frame=parsePolar(text);
    const source=selectedReadingSource(readingSource,sourceId);
    if(!frame||!source||!Number.isSafeInteger(turn)||turn<1){
      reset();
      return {answer:'unknown',reason:!source?'no-selected-source':'unsupported-question',evidence:[]};
    }
    if(frame.pronoun){
      if(prior?.source!==source||prior.turn+1!==turn){
        reset();
        return {answer:'unknown',reason:'missing-verified-antecedent',evidence:[]};
      }
      frame.subject=prior.subject;
    }
    reset();
    const candidates=anchoredClauses(frame,source.text).map(span=>({...span,score:score(span.predicate,frame.relation)}))
      .filter(span=>Number.isFinite(span.score)&&span.score>=0&&span.score<=1)
      .sort((left,right)=>right.score-left.score||left.start-right.start);
    const top=candidates[0];
    if(!top||top.score<threshold)
      return {answer:'unknown',reason:top?'uncertain-relation':'missing-anchored-evidence',evidence:[]};
    const opposite=candidates.find(span=>span.polarity!==top.polarity&&span.score>=Math.max(.5,threshold-.2));
    if(opposite) return {answer:'unknown',reason:'competing-evidence',evidence:[]};
    if(source.text.slice(top.start,top.end)!==top.text)
      return {answer:'unknown',reason:'stale-source-span',evidence:[]};
    prior={turn,source,subject:frame.subject};
    return {answer:top.polarity,reason:'anchored-relation',resolvedSubject:frame.subject,relation:frame.relation,
      evidence:[{sourceId:source.id,start:top.start,end:top.end,text:top.text,relationScore:top.score}]};
  }
  return {answer,reset};
}
