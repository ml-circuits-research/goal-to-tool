const MAX_PASSAGES = 6, MAX_TEXT = 16000, MAX_QUERY = 512;
const MAX_FOCUSES = 2, MAX_FOCUS_TEXT = 600, MAX_VIEW_TEXT = 1200;
const MIN_COVERAGE = .43, GUARD_GAP = .28, CONFLICT_GAP = .12;
const stop = new Set(('a an the what who whom whose when where why which how is was are were be been being do did does has had have of on in into at over under to for from by with and or as that this these those it its they them their he she her his my our we you your').split(' '));
const segmenter = typeof Intl.Segmenter==='function' ? new Intl.Segmenter('en',{granularity:'sentence'}) : null;
const tokens = text=>text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu)??[];
const label = text=>tokens(text).join(' ');
const termRoot = word=>{
    if (word.length>5 && /ies$/u.test(word)) return word.slice(0,-3)+'y';
    if (word.length>5 && /(?:ing|ed)$/u.test(word)) return word.replace(/(?:e?ing|ed)$/u,'');
    if (word.length>4 && /s$/u.test(word) && !/ss$/u.test(word)) return word.slice(0,-1);
    return word;
};
const terms = value=>new Set(tokens(value).filter(word=>!stop.has(word) && word.length>1).map(termRoot));
const say = reason=>({status:'abstained',reason});

function validateInput(input) {
    return typeof input?.question==='string' && input.question.trim() && input.question.length<=MAX_QUERY &&
        Array.isArray(input.passages) && input.passages.length>0 && input.passages.length<=MAX_PASSAGES &&
        input.passages.every(row=>typeof row?.id==='string' && row.id && row.id.length<=200 &&
            typeof row.text==='string' && row.text.trim() && typeof row.source==='string' && row.source.trim()) &&
        new Set(input.passages.map(row=>row.id)).size===input.passages.length &&
        input.passages.reduce((sum,row)=>sum+row.text.length,0)<=MAX_TEXT;
}
function lines(text) {
    const rows = segmenter ? Array.from(segmenter.segment(text),row=>({value:row.segment,index:row.index})) :
        Array.from(text.matchAll(/[^.!?]+[.!?]?/gu),match=>({value:match[0],index:match.index}));
    return rows.flatMap(({value,index})=>{
        const sentence = value.trim();
        if (!sentence) return [];
        const start = index+value.indexOf(sentence);
        return [{start,end:start+sentence.length,terms:terms(sentence)}];
    });
}

function rank(question,passages) {
    const query = terms(question);
    if (query.size<2) return [];
    const rows = passages.flatMap(passage=>{
        const sentences = lines(passage.text);
        return sentences.map((sentence,index)=>({passage,sentence,previous:sentences[index-1],next:sentences[index+1]}));
    });
    const count = rows.length;
    const weights = new Map([...query].map(term=>{
        const documentFrequency = rows.filter(row=>row.sentence.terms.has(term)).length;
        return [term,Math.log(1+(count-documentFrequency+.5)/(documentFrequency+.5))];
    }));
    const total = [...weights.values()].reduce((sum,weight)=>sum+weight,0);
    const support = set=>[...weights].reduce((score,[term,weight])=>score+(set?.has(term)?weight:0),0)/total;
    return rows.map(row=>{
        const direct = support(row.sentence.terms), adjacent = Math.max(support(row.previous?.terms),support(row.next?.terms));
        return {...row,direct,score:direct+.25*adjacent};
    }).sort((a,b)=>b.score-a.score || b.direct-a.direct || a.sentence.start-b.sentence.start);
}

function validated(result,passage,span=null,offset=0) {
    const proof = result?.evidence;
    if (result?.status!=='answered' || proof?.passageId!==passage.id ||
        !Number.isSafeInteger(proof.start) || !Number.isSafeInteger(proof.end) ||
        proof.start<0 || proof.end<=proof.start || proof.end>passage.text.length ||
        passage.text.slice(proof.start,proof.end)!==result.answer || proof.text!==result.answer) return null;
    const start = proof.start+offset, end = proof.end+offset;
    if (span && (start<span.start || end>span.end)) return null;
    return {start,end};
}
function views(row) {
    const {sentence,previous,next} = row;
    const windows = [previous && {start:previous.start,end:sentence.end},next && {start:sentence.start,end:next.end}]
        .filter(item=>item && item.end-item.start<=MAX_VIEW_TEXT);
    if (windows.length===1) windows.push({start:sentence.start,end:sentence.end});
    return windows;
}
function originalProof(result,passage,coordinates) {
    return {...result,evidence:{passageId:passage.id,source:passage.source,
        ...(passage.title && {title:passage.title}),...(passage.url && {url:passage.url}),
        ...coordinates,text:result.answer}};
}

/** Apply bounded focused retrieval to existing local extractor instances. */
export function createPassageReaderV2({reader,focusedReader=reader,policy='rescue'}={}) {
    if (typeof reader?.answer!=='function' || typeof focusedReader?.answer!=='function' ||
        !['rescue','guarded'].includes(policy)) throw TypeError('Invalid windowed reader configuration');
    async function answer(input,{signal}={}) {
        signal?.throwIfAborted();
        if (!validateInput(input)) return say('input-budget');
        const {question,passages} = input;
        const baseline = await reader.answer(input,{signal});
        const baselinePassage = passages.find(passage=>passage.id===baseline?.evidence?.passageId);
        const best = baselinePassage && validated(baseline,baselinePassage) ? baseline : null;
        if (best && policy==='rescue') return best;
        const ordered = rank(question,passages);
        const eligible = ordered.filter(({sentence,direct})=>direct>=MIN_COVERAGE && sentence.end-sentence.start<=MAX_FOCUS_TEXT)
            .slice(0,MAX_FOCUSES);
        const held = best && ordered.find(({passage,sentence})=>passage.id===best.evidence.passageId &&
            best.evidence.start>=sentence.start && best.evidence.end<=sentence.end);
        // Preserve answers across sentence boundaries. The focus test cannot assess them.
        if (best && (!held || !eligible.length || eligible[0].score-held.score<GUARD_GAP)) return best;

        const queryTerms = terms(question), proposals = [];
        for (const focus of eligible) {
            const {passage,sentence} = focus;
            const windows = views(focus);
            if (windows.length!==2) continue;
            const readings = [];
            for (const {start,end} of windows) {
                signal?.throwIfAborted();
                const view = {...passage,text:passage.text.slice(start,end)};
                const result = await focusedReader.answer({question,passages:[view]},{signal});
                const coordinates = validated(result,view,sentence,start);
                if (!coordinates || passage.text.slice(coordinates.start,coordinates.end)!==result.answer ||
                    ![...terms(result.answer)].some(term=>!queryTerms.has(term))) break;
                readings.push({...originalProof(result,passage,coordinates),focusScore:focus.score});
            }
            if (readings.length===2 && label(readings[0].answer)===label(readings[1].answer) &&
                readings[0].evidence.start===readings[1].evidence.start && readings[0].evidence.end===readings[1].evidence.end) {
                proposals.push(readings[0].margin<=readings[1].margin?readings[0]:readings[1]);
            }
        }
        const [winner,alternative] = proposals;
        if (winner && alternative && label(winner.answer)!==label(alternative.answer) &&
            winner.focusScore-alternative.focusScore<CONFLICT_GAP) return say('conflicting-focused-spans');
        if (winner) {
            const {focusScore,...result} = winner;
            return {...result,strategy:'corroborated-window'};
        }
        if (best) return say('weak-baseline-support');
        return baseline?.status==='abstained'?baseline:say('invalid-span');
    }
    return {answer};
}
