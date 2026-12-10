const words=text=>String(text??'').normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)??[];
const key=text=>words(text).join(' ');
const termSet=text=>new Set(words(text).filter(word=>word.length>2));
const overlap=(a,b)=>[...a].filter(word=>b.has(word)).length/Math.max(1,a.size);
const wh=text=>/^(who|whom|whose|what|when|where|which|why|how)\b/iu.exec(text.trim())?.[1]?.toLowerCase();
const singleton=/\b(?:he|she|it|his|her|its|him)\b/giu;
const stop=new Set(['a','an','and','as','at','but','during','for','he','her','him','his','i','in','is',
    'it','its','no','of','on','or','she','that','the','their','them','they','this','to','was','we','what',
    'when','where','which','who','with','yes','you','could','did','does','has','have','had','after','before','also']);
const meaningful=text=>new Set(words(text).filter(word=>word.length>2&&!stop.has(word)));
const contains=(text,phrase)=>(' '+key(text)+' ').includes(' '+key(phrase)+' ');
const sigmoid=x=>1/(1+Math.exp(-x));
const personQuestions=new Set(['who','whom','whose']);

export function referenceCue(question) {
    const seen=[...String(question??'').matchAll(singleton)];
    if(seen.length!==1 || !wh(question)) return null;
    return {pronoun:seen[0][0].toLowerCase(),role:wh(question),text:question};
}

export function candidateFeatures(question,candidate,{title='',turn}={}) {
    const questionTerms=meaningful(question.text), aliasTerms=termSet(candidate.alias);
    const evidence=meaningful(candidate.span), previous=meaningful(candidate.question);
    const role=wh(candidate.question??'');
    const age=Math.max(1,turn-candidate.turn);
    return [
        1/age, Math.log1p(Math.min(8,candidate.mentions??1))/2.2,
        Number(key(title)===key(candidate.alias)),
        Number(title!==''&&contains(title,candidate.alias)),
        Number(candidate.exactSpan===true),
        Number(personQuestions.has(role)),
        Number(question.pronoun==='it'||question.pronoun==='its'),
        Number(role===question.role),
        overlap(questionTerms,evidence),overlap(questionTerms,previous),
        overlap(aliasTerms,termSet(candidate.question)),
        Number(candidate.offset===0),
        Math.min(aliasTerms.size,6)/6,
        Number(personQuestions.has(role)&&!['it','its'].includes(question.pronoun)),
        overlap(meaningful(candidate.question),termSet(title))
    ];
}

/** The caller supplies authorized candidates. Returned identities are hypotheses. */
export function rankAntecedents({question,turn,sourceId,title,candidates,model}={}) {
    const cue=referenceCue(question);
    if (!cue || !Number.isSafeInteger(turn) || !Array.isArray(candidates) || candidates.length>32 ||
        typeof sourceId!=='string' || !Array.isArray(model?.weights) || model.weights.length!==15 ||
        !Number.isFinite(model.bias) || !model.weights.every(Number.isFinite)) return [];
    return candidates.filter(candidate=>candidate.verified===true&&candidate.sourceId===sourceId&&
        typeof candidate.id==='string'&&typeof candidate.alias==='string'&&!!key(candidate.alias)&&
        Number.isSafeInteger(candidate.turn)&&candidate.turn<turn&&candidate.turn>=turn-6)
        .map(candidate=>{
            const features=candidateFeatures(cue,candidate,{turn,title});
            const linear=features.reduce((sum,value,index)=>sum+value*model.weights[index],model.bias);
            return {id:candidate.id,score:sigmoid(linear)};
        }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
}
