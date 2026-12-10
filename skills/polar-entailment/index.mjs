import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';
import {convertPolar,lexicalDecision,sourceWindows} from './language.mjs';

export {createReadingSource} from '../evidence-qa/reading-source.mjs';
export {openEntailmentModel} from './runtime.mjs';

const noAnswer = reason => ({answer:'unknown',reason,evidence:[]});
const margin=.18;

function decide(windows, scores, threshold) {
    const candidates=[];
    for(const [index,score] of scores.entries()){
        if(!score)continue;
        for(const [label,opposite,answer] of [
            ['entailment','contradiction','yes'],['contradiction','entailment','no']
        ]){
            const probability=score[label];
            if(probability-Math.max(score[opposite],score.neutral)>=margin)
                candidates.push({answer,probability,...windows[index]});
        }
    }
    candidates.sort((left,right)=>right.probability-left.probability||
        left.text.length-right.text.length||left.start-right.start);
    const first=candidates[0];
    if(!first||first.probability<threshold)return noAnswer('uncertain-entailment');
    if(candidates.some(candidate=>candidate.answer!==first.answer&&candidate.probability>=.55))
        return noAnswer('competing-evidence');
    return {answer:first.answer,reason:'inferred-from-source',evidence:[first]};
}

export function createPolarEntailment({readingSource,model,threshold=1,mode='rerank'}={}) {
    if(!Number.isFinite(threshold)||threshold<.5||threshold>1||
        !['lexical','top-one','rerank'].includes(mode)||
        (mode!=='lexical'&&typeof model?.classify!=='function'))
        throw new TypeError('Expected a bounded polar inference configuration');
    let previous,revision=0;
    function reset() { previous=undefined; revision++; }
    async function answer({text,syntax,sourceId,turn,signal}={}) {
        const source=selectedReadingSource(readingSource,sourceId);
        const antecedent=source&&previous?.source===source&&previous.turn+1===turn
            ? previous.subject : undefined;
        reset();
        const attempt=revision;
        if(!source||!Number.isSafeInteger(turn)||turn<1)return noAnswer('no-selected-source');
        const frame=convertPolar(text,{story:source.text,syntax,antecedent});
        if(!frame)return noAnswer('unsupported-question');
        const windows=sourceWindows(source,frame,mode==='top-one'?1:5);
        const result=!windows.length ? noAnswer('missing-anchored-evidence') :
            mode==='lexical' ? lexicalDecision(frame,windows) :
            threshold===1 ? noAnswer('unqualified-model') :
            decide(windows,await model.classify(windows.map(window=>window.text),frame.proposition,{signal}),threshold);
        if(attempt!==revision||selectedReadingSource(readingSource,sourceId)!==source)
            return noAnswer('stale-reading-source');
        if(result.answer!=='unknown'){
            const [span]=result.evidence;
            if(span.sourceId!==sourceId||source.text.slice(span.start,span.end)!==span.text)
                return noAnswer('invalid-source-span');
            previous={source,subject:frame.subject,turn};
        }
        return {...result,...frame};
    }
    return {answer,reset};
}
