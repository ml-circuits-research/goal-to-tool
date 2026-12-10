export const relations = ['unrelated','location','composition','containment','membership','classification'];

const grammar = [
  ['location','(?:located in|found in|based in|inside|within|in)'],
  ['composition','(?:made out of|made of|composed of|formed from|built from|constructed from)'],
  ['membership','(?:a member of|part of|affiliated with)'],
  ['classification','(?:an?|classified as an?|a kind of)'],
];
const when = /\b(?:not|never|always|never|today|yesterday|tomorrow|currently|formerly|now|if|perhaps)\b/iu;
const phrase = /^\p{L}[\p{L}\p{M}\p{N}'’ -]{0,85}$/u;
const objectPhrase = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}'’ -]{0,85}$/u;
export const wordTokens = text => [...text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu)]
  .map(match => ({word:match[0].toLowerCase().replaceAll('’',"'"),start:match.index,end:match.index+match[0].length}));
export const words = text => wordTokens(text).map(item=>item.word);
export const normalizeAnchor = text => words(text).join(' ').replace(/^(?:the|a|an) /u,'');
const polarForms = [
  ...grammar.map(([name,predicate])=>[name,new RegExp('^(?:is|are|was|were)\\s+(.+?)\\s+(' + predicate + ')\\s+(.+?)$','iu')]),
  ['containment',/^(?:does|do|did)\s+(.+?)\s+(contain|include|hold|house|store)\s+(.+?)$/iu],
  ['membership',/^(?:does|do|did)\s+(.+?)\s+(belong to)\s+(.+?)$/iu],
];

export function parsePolar(text) {
  if (typeof text !== 'string' || text.length > 210 || !/^[^?!;\r\n]+\?\s*$/u.test(text) || when.test(text))
    return null;
  const normalized = text.trim().slice(0,-1).replace(/^and\s+/iu,'').trim();
  for (const [relation,expression] of polarForms) {
    const match = expression.exec(normalized);
    if (!match) continue;
    const subject = normalizeAnchor(match[1]), object = normalizeAnchor(match[3]);
    if (!phrase.test(match[1]) || !objectPhrase.test(match[3]) || !subject || !object || subject === object ||
        /\b(?:or|and)\b/u.test(subject+' '+object))
      return null;
    return {subject,object,relation,predicate:match[2].toLowerCase(),pronoun:/^(?:it|he|she|they)$/u.test(subject)};
  }
  return null;
}

const uncertainty = /\b(?:except|unless|rather than|instead of|but|or|although|if|maybe|apparently|seems?|allegedly|reportedly|formerly|previously|may|might|would|suggests?|claims?|said|heard|quoted|hypothetical|not only|no longer)\b/iu;
function anchorAt(tokens,anchor,at) {
  return anchor.every((word,i)=>tokens[at+i]?.word===word);
}

export function anchoredClauses(frame,text) {
  if (typeof text !== 'string' || text.length > 10000) throw new TypeError('Expected one bounded supplied text');
  const subject = frame.subject.split(' '), object = frame.object.split(' ');
  const matches = [];
  for (const sentence of text.matchAll(/[^.!?;\r\n]+(?:[.!?]|(?=;|\r|\n|$))/gu)) {
    const leading = /^\s*/u.exec(sentence[0])[0].length;
    const source = sentence[0].trim();
    if (!source || source.length > 320 || uncertainty.test(source) || /[“”"\[\]]/u.test(source))
      continue;
    const tokens = wordTokens(source);
    const first = ['the','a','an'].includes(tokens[0]?.word) ? 1 : 0;
    if (!anchorAt(tokens,subject,first)) continue;
    const endSubject = first + subject.length;
    if (tokens.slice(endSubject).some((_,index)=>anchorAt(tokens,subject,endSubject+index))) continue;
    const occurrences = tokens.map((_,index)=>index)
      .filter(index=>index>endSubject && anchorAt(tokens,object,index));
    if (occurrences.length !== 1) continue;
    const startObject = occurrences[0];
    const predicateTokens = tokens.slice(endSubject,startObject);
    if (predicateTokens.length > 16 || /[,;:]/u.test(source.slice(tokens[endSubject-1].end,tokens[startObject].start)))
      continue;
    const predicateWords = predicateTokens.map(token=>token.word);
    const negative = predicateWords.filter(word=>word==='not'||word==='never');
    const tail = tokens.slice(startObject+object.length).map(token=>token.word);
    if (negative.length > 1 || tail.includes('not') || tail.includes('never') ||
        predicateWords.includes('no') || /\band\b/u.test(predicateWords.join(' ')))
      continue;
    const relationWords = predicateWords.filter(word=>word!=='not'&&word!=='never');
    if (!relationWords.length) continue;
    matches.push({start:sentence.index+leading,end:sentence.index+leading+source.length,text:source,
      predicate:relationWords.join(' '),polarity:negative.length ? 'no' : 'yes'});
  }
  return matches;
}

const simple = {
  location:/^(?:(?:is|are|was|were) (?:located |found |based )?)?(?:in|inside|within)$/u,
  composition:/^(?:is|are|was|were) (?:made out of|made of|composed of|formed from|built from|constructed from)$/u,
  containment:/^(?:(?:does|do|did) )?(?:contain(?:s|ed)?|include(?:s|d)?|hold(?:s)?|house(?:s|d)?|store(?:s|d)?)$/u,
  membership:/^(?:(?:is|are|was|were) (?:a member of|part of|affiliated with)|(?:(?:does|did) )?belong(?:s|ed)? to)$/u,
  classification:/^(?:is|are|was|were) (?:a|an|classified as a|classified as an|a kind of)$/u,
};
export function lexicalRelation(predicate,relation) {
  return Number(simple[relation]?.test(predicate) ?? false);
}
