import {parseSop} from '../../lib/sop.mjs';
import {readYearSpan} from '../catalog-read/date-span.mjs';
import {passageRelationText} from './relation-asset.generated.mjs';

const array = value=>value===undefined?[]:Array.isArray(value)?value:[value];
const normalized = value=>String(value??'').normalize('NFKC').replace(/[’‘]/gu,"'").toLowerCase().trim()
  .replace(/\s+/gu,' ');
const quote = value=>value.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
const properSubject = /^\p{Lu}[\p{L}\p{M}\p{N}'’.-]*(?: \p{Lu}[\p{L}\p{M}\p{N}'’.-]*){0,5}$/u;
const article = '(?:(?:the|a|an)\\s+)?';
const gap = '[\\s:"“”\x27‘’(]*';
const endBound = '(?=$|[^\\p{L}\\p{N}])';
const startBound = '(?:^|[^\\p{L}\\p{N}])';
const relationRows = parseSop(passageRelationText).wires.map(row=>{
  const request = array(row.request);
  const surface = request.map(quote).sort((a,b)=>b.length-a.length).join('|');
  const prefix = array(row.prefix).map(quote).sort((a,b)=>b.length-a.length).join('|');
  const suffix = array(row.suffix).map(quote).sort((a,b)=>b.length-a.length).join('|');
  return {id:row.id.$ref,label:row.label,family:row.family,field:row.field,value:row.value,request,concept:array(row.concept),action:array(row.action),
    before:new RegExp(startBound+'(?<predicate>'+prefix+')'+gap+article+gap+'$','iu'),
    beforeNot:new RegExp(startBound+'(?<predicate>'+prefix+')\\s+(?:not|never)'+gap+article+gap+'$','iu'),
    after:new RegExp('^'+gap+'(?<predicate>'+suffix+')'+endBound,'iu'),
    afterNot:new RegExp('^'+gap+'(?:is|was)\\s+not\\s+(?:its|the)\\s+(?:'+surface+')'+endBound,'iu'),
    labelBefore:new RegExp(startBound+'(?<predicate>'+surface+')\\s*:'+gap+article+gap+'$','iu'),
    objectOf:new RegExp('\\s+(?:'+surface+')\\s+of\\s+(.{1,70}?)\\s+(?:is|was)'+gap+article+gap+'$','iu'),
    question:new RegExp('^what (?:is|was|are|were) (?:the )?(?:'+surface+') (?:of|for) .+\\?$|'+
      '^what (?:is|was|are|were) .+?\x27s (?:'+surface+')\\?$','iu'),
  };
});
const standardRelations=relationRows.filter(row=>!row.field);
const nativeFields=new Set(relationRows.map(row=>row.field).filter(Boolean));
export const hasNativePassageFieldSupport=field=>nativeFields.has(field);
const concepts = new Set(standardRelations.flatMap(row=>row.concept));
const valueTypes={
  year:{test:value=>Boolean(readYearSpan(value))},
  number:/^(?:0|[1-9][0-9]*|[1-9][0-9]{0,2}(?:,[0-9]{3})+)$/u,
  place:{test(value) {
    const parts=value.split(/,\s+/u);
    return parts.length<=3&&parts.every(part=>properSubject.test(part));
  }},
  'time-zone':/^(?:UTC(?:[+-][0-9]{1,2}(?::[0-9]{2})?)?|[A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/u
};

function headName(rows,term) {
  if (typeof term==='string') return term;
  const node = rows.find(row=>row.id.$ref===term?.$ref);
  const names = array(node?.name);
  return names.every(value=>typeof value==='string')?names.join(' '):'';
}
function requested(input, allowAction) {
  const rows = parseSop(input.sop).wires;
  const root = rows[0], concept = normalized(root?.concept);
  const typed = standardRelations.filter(row=>
    row.concept.includes(concept) || allowAction && row.action.includes(concept) || array(root?.property).some(property=>
      row.request.includes(normalized(property)) || row.request.includes(normalized(property)+' '+concept)));
  const phrase = normalized(input.text).replace(/\s+\?$/u,'?');
  const surfaced = standardRelations.filter(row=>row.question.test(phrase));
  if (typed.length && surfaced.length && !typed.some(row=>surfaced.includes(row))) return {ambiguous:true};
  const choices = [...new Set([...typed,...surfaced])];
  if (choices.length>1) return {ambiguous:true};
  if (!choices.length) return null;
  const subject = [root?.possessor,root?.theme,root?.topic].flatMap(array).map(term=>headName(rows,term))
    .find(value=>value && !concepts.has(normalized(value)) && properSubject.test(value.trim()));
  return {relation:choices[0],subject};
}

function ownerBefore(text) {
  const possessive = /(?:^|[.!?,;(]\s*|^\s*)([\p{Lu}][\p{L}\p{M}\p{N}'’ .-]{0,66})['’]s\s*$/u.exec(text)?.[1];
  if (possessive && properSubject.test(possessive.trim())) return possessive.trim();
  const copula = /(?:^|[.!?,;(]\s*|^\s*)([\p{Lu}][\p{L}\p{M}\p{N}'’ .-]{0,66})\s*(?:\(|\b(?:is|was)\s+)$/u.exec(text)?.[1];
  return copula && properSubject.test(copula.trim())?copula.trim():null;
}
function ownerAfter(text) {
  const name = text.trim().split(/[.,;!?)]/u,1)[0]?.trim();
  return name && properSubject.test(name)?name:null;
}
// Look back to the start of a single proper designation when the extractor starts inside it.
function valuePrefixes(left) {
  const values = [left];
  const tail = /(?:^|\s)((?:\p{Lu}[\p{L}\p{M}\p{N}'’-]*|of|de|del|da|van|von)\s+)$/u;
  let text = left;
  for (let index=0;index<8;index++) {
    const match = tail.exec(text);
    if (!match) break;
    text = text.slice(0,text.length-match[1].length);
    values.push(text);
  }
  return values;
}
const tentative = /\b(?:not|never|allegedly|supposedly|reportedly|perhaps|possibly|purportedly|mistakenly)\s*$/iu;

function witnesses(passage,{start,end},title,relations) {
  const left = passage.slice(Math.max(0,start-176),start), right = passage.slice(end,end+130);
  const matches = [], prefixes = valuePrefixes(left);
  for (const row of relations) {
    const object = prefixes.map(prefix=>row.objectOf.exec(prefix)).find(Boolean);
    const prefixWitness = prefixes.map(prefix=>{
      const denied = row.beforeNot.exec(prefix);
      const before = denied??row.before.exec(prefix)??row.labelBefore.exec(prefix);
      return before ? {prefix,before,denied:Boolean(denied)} : null;
    }).find(Boolean);
    const after = row.after.exec(right);
    const negative = row.afterNot.exec(right);
    if (object) {
      const owner = object[1].trim();
      if (properSubject.test(owner)) matches.push({row,owner,negative:false});
    }
    if (prefixWitness) {
      const {prefix,before,denied} = prefixWitness;
      const index = prefix.toLowerCase().lastIndexOf(before.groups.predicate.toLowerCase());
      const subject = prefix.slice(0,index);
      // A simple article lead can name its subject before a copular description.
      const declared = title && new RegExp('^'+quote(title)+'\\s+(?:is|was)\\s+[^.,;:()]{1,100}\\s$','iu').test(subject) &&
        !/\b(?:and|or|but|who|which|that|whose|if|when|while|after|before|not|never|said|claims?|about|by)\b/iu.test(subject.slice(title.length));
      const sentenceStart=subject.split(/(?<=[.!?])\s+/u).at(-1)?.trim()??'';
      const direct=row.field&&properSubject.test(sentenceStart)?sentenceStart:null;
      matches.push({row,owner:ownerBefore(subject)||direct||(declared?title:null),negative:denied||tentative.test(subject)});
    }
    if (after) {
      const rest = right.slice(after[0].length);
      matches.push({row,owner:ownerAfter(rest),negative:false});
    }
    if (negative) matches.push({row,owner:null,negative:true});
  }
  return matches;
}

/** Detect an explicitly different relation attached to exactly the proposed literal span. */
export function checkPassageRelation(input,passage,proposal,{requireOwner=false,owner,field}={}) {
  const candidates=field?relationRows.filter(row=>row.field===field):standardRelations;
  const ask=field?(owner&&candidates.length===1?{relation:candidates[0],subject:owner}:null):requested(input,requireOwner);
  if (!ask) return {status:'unscoped'};
  if (ask.ambiguous) return {status:'ambiguous-question'};
  const {relation,subject=owner} = ask;
  if (field) {
    const answer=passage.text.slice(proposal.start,proposal.end);
    const following=passage.text.slice(proposal.end,proposal.end+24);
    if (/[\p{L}\p{N}]/u.test(passage.text[proposal.start-1]??'')||
        /^[\p{L}\p{N}]|^,\d|^\s+(?:\p{Lu}[\p{L}\p{M}]|and\b)/u.test(following)||
        relation.value&&!valueTypes[relation.value]?.test(answer))return {status:'unwitnessed',requested:relation.label};
  }
  if (owner && normalized(owner)!==normalized(subject)) return {status:'different-subject',requested:relation.label};
  const evidence = witnesses(passage.text,proposal,requireOwner ? passage.title.replace(/\s+\([^()]+\)$/u,'') : undefined,candidates);
  const agreesOwner = witness=>subject && witness.owner ? normalized(subject)===normalized(witness.owner) : !requireOwner;
  const matching = evidence.filter(witness=>witness.row===relation && agreesOwner(witness));
  const contrary = evidence.filter(witness=>!witness.negative && witness.row!==relation && agreesOwner(witness));
  if (matching.some(witness=>witness.negative))
    return {status:'ambiguous-source',requested:relation.label};
  const sameFamily = contrary.filter(witness=>witness.row.family===relation.family);
  if (matching.length && sameFamily.length)
    return {status:'ambiguous-source',requested:relation.label};
  if (matching.length) return {status:'supported',requested:relation.label};
  if (contrary.length) return {status:'different-relation',requested:relation.label,
    observed:[...new Set((sameFamily.length?sameFamily:contrary).map(witness=>witness.row.label))]};
  if (evidence.some(witness=>!witness.negative && witness.owner && !agreesOwner(witness)))
    return {status:'different-subject',requested:relation.label};
  return {status:'unwitnessed',requested:relation.label};
}
