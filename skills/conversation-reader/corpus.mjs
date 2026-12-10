import {createHash} from 'node:crypto';
import {random} from '../../lib/intuition/dataset.mjs';
import {relations} from './language.mjs';

const verbs = {
  train:{
    location:['is located in','stands in','can be found in','sits inside','lies within','is based in','is in'],
    composition:['is made of','is composed of','consists of','is constructed from','is largely made of','is built from'],
    containment:['contains','includes','houses','stores','holds','encloses','has inside'],
    membership:['belongs to','is a member of','counts among','is part of','is affiliated with','forms part of'],
    classification:['is a','is classified as a','is regarded as a','is a kind of','is classed as a'],
    unrelated:['was compared with','is seen beside','is mentioned near','is named after','is discussed alongside',
      'was replaced by','was repaired by','is marked with','is pictured against','is contrasted with'],
  },
  validation:{
    location:['is situated inside','lies in','stands within','is found inside'],
    composition:['is mainly composed of','is fashioned from','is assembled from','consists mostly of'],
    containment:['includes within its walls','holds inside','stores within itself'],
    membership:['is listed as a member of','is among the members of','is counted as part of'],
    classification:['is usually classified as a','is categorized as a','is considered a'],
    unrelated:['is advertised alongside','is briefly compared with','was named for','is often pictured alongside'],
  },
  test:{
    location:['is situated within','sits in','is found within','can be located in'],
    composition:['is composed mostly of','is built chiefly from','is formed largely from','consists almost entirely of'],
    containment:['contains within it','houses inside itself','encloses within its walls'],
    membership:['is a constituent member of','is included as a member of','belongs as a member to'],
    classification:['is classified in the category of','is broadly categorized as a','is generally considered a'],
    unrelated:['is pictured beside','is compared alongside','is named in honor of','is reviewed together with'],
  },
  'conflict-audit':{
    location:['is situated in','sits at a site in','stands somewhere in'],
    composition:['is primarily composed of','consists chiefly of','has been formed from'],
    containment:['contains inside itself','holds within it','includes inside'],
    membership:['is enrolled as a member of','is a recognized part of','belongs to the membership of'],
    classification:['is identified as a','is described as a kind of','is classified under the category of'],
    unrelated:['is inspected beside','is discussed before','was catalogued alongside'],
  },
};
const counts = {train:720,validation:144,test:240,'conflict-audit':240};
const seeds = {train:8519000,validation:9622000,test:17002000,'conflict-audit':27200101};
const names = {train:['Vamex','Orulo','Sevin'],validation:['Pilnor','Jaledo','Quixa'],test:['Hovar','Nexali','Gutimo'],
  'conflict-audit':['Brevoli','Tamis','Odrin']};
const questions = {
  location:(s,o)=>`Is ${s} in ${o}?`,
  composition:(s,o)=>`Is ${s} made of ${o}?`,
  containment:(s,o)=>`Does ${s} contain ${o}?`,
  membership:(s,o)=>`Is ${s} part of ${o}?`,
  classification:(s,o)=>`Is ${s} a ${o}?`,
};
const alternatives = {
  location:(s,o)=>`Is ${s} located in ${o}?`,
  composition:(s,o)=>`Is ${s} constructed from ${o}?`,
  containment:(s,o)=>`Does ${s} hold ${o}?`,
  membership:(s,o)=>`Does ${s} belong to ${o}?`,
  classification:(s,o)=>`Is ${s} classified as a ${o}?`,
};

function shuffle(items,rng) {
  for (let i=items.length-1;i>0;i--) {
    const at=Math.floor(rng()*(i+1));[items[i],items[at]]=[items[at],items[i]];
  }
  return items;
}
function negative(predicate) {
  if (/^(?:is|are|was|were|can)\b/u.test(predicate)) return predicate.replace(/^(\S+)\s/u,'$1 not ');
  const [verb,...rest] = predicate.split(' ');
  const singular = {houses:'house',stores:'store',holds:'hold',includes:'include',consists:'consist',lies:'lie',
    stands:'stand',counts:'count',forms:'form',sits:'sit',contains:'contain',encloses:'enclose',belongs:'belong'};
  return ['does','not',singular[verb] ?? verb,...rest].join(' ');
}

function world(split,index) {
  const rng=random(seeds[split]+index*11), pick=values=>values[Math.floor(rng()*values.length)];
  let ordinal=0;
  const noun=()=>pick(names[split]) + ' ' + createHash('sha256').update(split+'/'+index+'/'+ordinal++)
    .digest('hex').slice(0,split==='conflict-audit'?12:6);
  const facts=[], turns=[];
  const add=(subject,relation,object,polarity)=>{
    const raw=pick(verbs[split][relation]);
    const predicate=polarity==='no'?negative(raw):raw;
    const sentence=subject + ' ' + predicate + ' ' + object + '.';
    facts.push({subject,relation,object,polarity,predicate,sentence});
  };
  let subject=noun();
  for(let i=0;i<3;i++){
    const old=subject;
    if(i===2 && rng()<.45) subject=noun();
    const relation=pick(relations.slice(1)), object=noun();
    const desired=pick(['yes','no','unknown']);
    const scenario=Math.floor(rng()*6);
    if(desired==='unknown'){
      if(scenario===0 || scenario===1) {
        add(subject,relation,object,'yes');add(subject,relation,object,'no');
      } else if(scenario===2) add(object,relation,subject,'yes');
      else if(scenario===3) add(subject,'unrelated',object,'no');
      else if(scenario===4) add(subject,pick(relations.slice(1).filter(name=>name!==relation)),object,'yes');
      else add(noun(),relation,object,'yes');
    } else add(subject,relation,object,desired);
    if (i!==1 || rng()<.7) add(noun(),relation,object,pick(['yes','no']));
    add(subject,'unrelated',noun(),'yes');
    const usePronoun=i>0 && old===subject && (i===1||rng()<.65);
    const form=pick([questions,alternatives])[relation];
    turns.push({subject,object,relation,question:(usePronoun&&rng()<.55?'And ':'')+form(usePronoun?'it':subject,object),
      pronoun:usePronoun,replace:usePronoun&&i===2&&scenario===0});
  }
  shuffle(facts,rng);
  const text=facts.map(fact=>fact.sentence).join(' ');
  let offset=0;
  for(const fact of facts){
    fact.start=offset;fact.end=offset+fact.sentence.length;offset=fact.end+1;
  }
  let context;
  for(const turn of turns){
    const unresolved=turn.pronoun&&(context!==turn.subject||turn.replace);
    const found=facts.filter(fact=>fact.subject===turn.subject&&fact.relation===turn.relation&&fact.object===turn.object);
    const polarity=[...new Set(found.map(fact=>fact.polarity))];
    turn.answer=unresolved||polarity.length!==1?'unknown':polarity[0];
    turn.evidence=turn.answer==='unknown'?[]:found.map(({start,end})=>({start,end}));
    context=turn.answer==='unknown'?undefined:turn.subject;
  }
  return {id:split+'-'+index,text,facts,turns};
}

export function makeCorpus(split) {
  if(!Object.hasOwn(counts,split))throw TypeError('Unknown reader corpus split');
  return Array.from({length:counts[split]},(_,i)=>world(split,i));
}
