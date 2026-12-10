import {createHash} from 'node:crypto';

export const digest = text => createHash('sha256').update(text).digest('hex');
const key = value => value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
export const eligible = (text, question, prior) => prior.length > 0 && text.length <= 16000 &&
  question.length <= 512 && /^[^\p{L}\p{N}]*(?:who|what|which|when|where|why|how|whose|whom)\b/iu.test(question) &&
  (question.match(/\?/gu)?.length ?? 0) <= 1;

export function quacPanels(data) {
  const articleSide = title => Number.parseInt(digest('dialogue-evidence-ranking/v1/article/' + key(title)).slice(0,2),16)<48;
  const seenPassages = new Map();
  for(const article of data) {
    const held = articleSide(article.title);
    for(const passage of article.paragraphs) {
      const hash=digest(key(passage.context));
      const earlier=seenPassages.get(hash);
      seenPassages.set(hash, earlier!==undefined && earlier!==held ? 'cross-split' : held);
    }
  }
  const groups={fit:[],held:[]};
  const skip=new Set();
  for(const article of data) {
    const held=articleSide(article.title);
    for(const passage of article.paragraphs) {
      const text=passage.context, hash=digest(key(text));
      if(seenPassages.get(hash)==='cross-split')continue;
      const prior=[];
      for(const [index,{question,id,orig_answer:annotation}] of passage.qas.entries()) {
        if(eligible(text,question,prior)&&!skip.has(id)){
          const order=digest('dialogue-evidence-ranking/v1/item/'+id);
          groups[held?'held':'fit'].push({id,turn:index+1,text,question,priorQuestions:prior.slice(-3),order,
            article:key(article.title),annotation});
          skip.add(id);
        }
        prior.push(question);
      }
    }
  }
  for(const rows of Object.values(groups))rows.sort((a,b)=>a.order.localeCompare(b.order));
  return groups;
}

export function positiveSentences({text,annotation}, sentences) {
  if (!annotation || typeof annotation.text!=='string' || annotation.text==='CANNOTANSWER' || !annotation.text.trim())
    return [];
  const reference=annotation.text;
  let start=annotation.answer_start;
  if(text.slice(start,start+reference.length)!==reference) {
    const nearby=text.indexOf(reference,Math.max(0,start-8));
    if(nearby<0 || Math.abs(nearby-start)>8)return [];
    start=nearby;
  }
  const stop=start+reference.length;
  const clipped=sentences.map(sentence=>({index:sentence.index,
    overlap:Math.max(0,Math.min(stop,sentence.end)-Math.max(start,sentence.start))}));
  const maximum=Math.max(0,...clipped.map(row=>row.overlap));
  if(maximum<Math.min(3,reference.trim().length))return [];
  return clipped.filter(row=>row.overlap>=maximum*.5 && row.overlap>=Math.min(3,reference.trim().length))
    .sort((a,b)=>b.overlap-a.overlap||a.index-b.index).map(row=>row.index);
}
