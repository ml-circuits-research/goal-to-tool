const segmenter = new Intl.Segmenter('en', {granularity:'sentence'});
const omit = new Set('a an are am and as at be been but by can could did do does for from had has have he her his how i if in is it its me more of on or our she so than that the their them then there these they this those to too up us was we were what when where which who whom whose why will with would you your'.split(' '));
const root = word => word.length > 5 ? word.replace(/(?:ing|ed|s)$/u,'') : word;
const words = text => (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(root);
const content = tokens => [...new Set(tokens.filter(term => !omit.has(term)))];
const detailTypes = ['who', 'where', 'when', 'how many', 'why', 'what', 'which'];

export const temporalIndices = Object.freeze([18,19,20,21,22,23,24]);

export function sourceSentences(source) {
  if (typeof source !== 'string' || source.length > 16000) return [];
  return [...segmenter.segment(source)].flatMap(({segment,index}) => {
    const text = segment.trim();
    if (!text) return [];
    const start = index + segment.indexOf(text);
    const sequence = words(text);
    return [{start,end:start+text.length,text,sequence,terms:new Set(content(sequence))}];
  }).slice(0,200);
}

function query(value, idf) {
  const sequence = words(value);
  const terms = content(sequence);
  const grams = sequence.slice(1).map((term,index) => sequence[index]+' '+term)
    .filter(gram => gram.split(' ').some(word => !omit.has(word)));
  return {terms,grams, weight:terms.reduce((total,term)=>total+idf(term),0)};
}

function overlap(query, sentence, idf) {
  const hits = query.terms.filter(term => sentence.terms.has(term));
  const weight = hits.reduce((sum,term)=>sum+idf(term),0);
  const text=' '+sentence.sequence.join(' ')+' ';
  const phrases=query.grams.filter(gram=>text.includes(' '+gram+' ')).length;
  return [weight,hits.length,phrases];
}

function lexicalScore([weight,count,phrases], query, sentence) {
  return (weight+.7*phrases) / Math.max(1,query.weight) * (44/(30+sentence.sequence.length)) ** .35 +
    .025*Math.min(5,count);
}

export function sourceRankInputs({question, text, priorQuestions=[]}) {
  if (typeof question!=='string' || !question.trim() || question.length>512 ||
      !Array.isArray(priorQuestions) || priorQuestions.some(value=>typeof value!=='string')) return [];
  const sentences=sourceSentences(text);
  if (!sentences.length) return [];
  const df=new Map();
  for(const sentence of sentences)
    for(const term of sentence.terms) df.set(term,(df.get(term)??0)+1);
  const idf=term=>1+Math.log((sentences.length+1)/(1+(df.get(term)??0)));
  const current=query(question,idf);
  const history=priorQuestions.slice(-3).reverse().map(text=>query(text.slice(0,512),idf));
  const priorRows=history.map(prior=>sentences.map(sentence=>lexicalScore(overlap(prior,sentence,idf),prior,sentence)));
  const anchors=priorRows.map(scores=>{
    const max=Math.max(...scores);
    return max>0 ? scores.indexOf(max) : -1;
  });
  const position = detailTypes.findIndex(type=>question.toLowerCase().trim().startsWith(type+' '));
  return sentences.map((sentence,index)=>{
    const match=overlap(current,sentence,idf);
    const [weight,count,phrases]=match;
    const lexical=lexicalScore(match,current,sentence);
    const historyMatch=priorRows.map(row=>row[index]);
    const distance=anchor=>anchor<0 ? 0 : 1/(1+Math.abs(index-anchor));
    const closest = anchors[0]??-1;
    const prev=historyMatch[0]??0;
    const other=Math.max(0,...historyMatch.slice(1));
    const numbers=(sentence.text.match(/\b\d+\b/gu)??[]).length;
    const proper=(sentence.text.match(/\b[A-Z][a-z]+\b/gu)??[]).length;
    const localPhrase=sentence.text.match(/\b(?:in|on|at|near|from|to|during)\s+[\p{L}\p{N}]/giu)?.length??0;
    const d=distance(closest);
    const features=[
      lexical, weight/Math.max(1,current.weight), Math.min(5,count)/5, Math.min(4,phrases)/4,
      prev,other,Math.min(1,prev+.5*other),Math.min(1,lexical+prev),lexical*prev,
      index/Math.max(1,sentences.length-1),Math.min(65,sentence.sequence.length)/65,
      Math.min(5,numbers)/5,Math.min(6,proper)/6,Math.min(5,localPhrase)/5,
      (position===0?Math.min(6,proper):0)/6,
      (position===1?Math.min(5,localPhrase):0)/5,
      (position===2||position===3?Math.min(4,numbers):0)/4,
      position===4 && /\b(?:because|since|so that|therefore|due to)\b/iu.test(sentence.text)?1:0,
      d,Math.max(0,...anchors.slice(1).map(distance)),closest>=0 && index>=closest?d:0,
      closest>=0 && index<closest?d:0,lexical*d,prev*d,
      closest>=0 && index===closest?1:0
    ];
    return {...sentence,index,lexical,history:lexical+.35*prev+.15*other,proximity:d,features};
  });
}

export function proposalScore(feature, weights) {
  return weights.reduce((sum,weight,index)=>sum+weight*feature[index],0);
}

export function proposeDialogueEvidence({question,text,sourceId,priorQuestions=[],weights,limit=3,
    strategy=weights?'learned':'lexical-history'}) {
  if (typeof sourceId!=='string' || !sourceId || !Number.isInteger(limit) || limit<1 || limit>8 ||
      !['learned','lexical','lexical-history'].includes(strategy)) return [];
  if (strategy==='learned' && (!Array.isArray(weights) || weights.length!==25 || !weights.every(Number.isFinite)))
    return [];
  const score = strategy==='learned' ? row=>proposalScore(row.features,weights)
    : strategy==='lexical' ? row=>row.lexical : row=>row.history;
  return sourceRankInputs({question,text,priorQuestions}).map(row=>({
    sourceId,index:row.index,start:row.start,end:row.end,text:row.text,score:score(row)
  })).sort((a,b)=>b.score-a.score || a.index-b.index).slice(0,limit);
}
