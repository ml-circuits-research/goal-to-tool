import {parseSop} from '../../lib/sop.mjs';

const auxiliary = /^(?:and\s+)?(is|are|was|were|has|have|had|does|do|did|can|could|will|would|should)\s+(.+?)\??$/iu;
const stops = new Set(['a','an','and','are','as','at','be','by','can','could','did','do','does','for','from',
    'had','has','have','in','is','of','on','or','the','to','was','were','will','with','would']);
const pronouns = new Set(['he','she','it','they']);
const only = (value,keys) => Object.keys(value??{}).every(key=>['id','type',...keys].includes(key));
const asList = value => value===undefined?[]:Array.isArray(value)?value:[value];

export const words = text => [...text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu)]
    .map(match=>({text:match[0],term:match[0].toLowerCase().replaceAll('’',"'"),start:match.index,end:match.index+match[0].length}));
const terms = text => words(text).map(word=>word.term);
const matchAt = (haystack,needle,at) => needle.length>0&&needle.every((token,i)=>haystack[at+i]===token);
const has = (haystack,needle) => haystack.some((_,at)=>matchAt(haystack,needle,at));

function syntaxSubject(source,tail,aux) {
    try{
        const {wires}=parseSop(source);
        const clauses=wires.filter(w=>w.type==='syntax.clause');
        if(clauses.length!==1||clauses[0].form!=='interrogative'||clauses[0].negation||
           !asList(clauses[0].auxiliary).some(word=>word.toLowerCase()===aux))return null;
        const head=wires.find(w=>w.id.$ref===clauses[0].subject?.$ref);
        if(head?.type!=='syntax.nominal'||!only(head,['head','dependent']))return null;
        const label=terms([...asList(head.dependent),head.head].join(' '));
        if(label.length>14||!matchAt(tail.map(word=>word.term),label,0)||label.length>=tail.length)return null;
        return {length:label.length,method:'syntax'};
    }catch{
        return null;
    }
}

function literalSubject(tail,story) {
    const source=terms(story), input=tail.map(word=>word.term);
    for(let length=Math.min(tail.length-1,12);length>0;length--){
        const label=input.slice(0,length);
        if(label.every(word=>stops.has(word))||stops.has(label.at(-1)))continue;
        if(has(source,label))return {length,method:'source-anchor'};
    }
    return null;
}

/** Invert one affirmative English polar question without generating a claim from the source. */
export function convertPolar(question, {story='',syntax,antecedent}={}) {
    if(typeof question!=='string'||question.length>300||
       /[!?;\r\n]/u.test(question.trim().replace(/\?$/u,'')))return null;
    const parsed=auxiliary.exec(question.trim());
    if(!parsed)return null;
    const aux=parsed[1].toLowerCase(), body=parsed[2].trim(), tail=words(body);
    if(tail.length<2||tail.some(({term})=>['not','never','then','instead','please','only'].includes(term))||
       /\b(?:you|your|i|me|my|we|our)\b/iu.test(body))return null;
    let actor,method,remainder;
    if(pronouns.has(tail[0].term)){
        if(!antecedent)return null;
        actor=antecedent;
        method='prior-verified-subject';
        remainder=body.slice(tail[0].end).trim();
    }else{
        const witness=Array.isArray(syntax)&&syntax.length===1&&typeof syntax[0]==='string'&&syntax[0].length<=8192
            ? syntaxSubject(syntax[0],tail,aux) : null;
        const anchor=witness??literalSubject(tail,story);
        if(!anchor)return null;
        actor=body.slice(0,tail[anchor.length-1].end);
        method=anchor.method;
        remainder=body.slice(tail[anchor.length-1].end).trim();
    }
    if(!actor||!remainder||!terms(remainder).some(word=>!stops.has(word)))return null;
    const subject=actor[0].toUpperCase()+actor.slice(1);
    return {subject,proposition:`${subject} ${aux} ${remainder}.`,method};
}

export function sourceWindows(source,proposition,limit=5) {
    if(!source||typeof source.text!=='string'||source.text.length>10000)
        throw TypeError('Expected one bounded selected source');
    const windows=[], sentences=[];
    for(const part of source.text.matchAll(/(?:[^\r\n]+?)(?:(?<=[.!?])(?=\s|$)|(?=[\r\n]|$))/gu)){
        const text=part[0].trim();
        const start=part.index+part[0].indexOf(text);
        if(text)sentences.push({start,end:start+text.length});
    }
    for(const [index,sentence] of sentences.entries()){
        const ends=[sentence.end];
        if(sentences[index+1])ends.push(sentences[index+1].end);
        for(const end of ends){
            if(end-sentence.start>680)continue;
            const text=source.text.slice(sentence.start,end);
            windows.push({text,start:sentence.start,end,sourceId:source.id,terms:terms(text)});
        }
    }
    const query=new Set(terms(proposition.proposition).filter(word=>!stops.has(word)));
    const anchor=terms(proposition.subject).filter((word,index)=>index!==0||!['a','an','the'].includes(word));
    const documentCounts=new Map();
    for(const window of windows)for(const word of new Set(window.terms))
        documentCounts.set(word,(documentCounts.get(word)??0)+1);
    return windows.filter(window=>has(window.terms,anchor)).map(window=>{
        const found=new Set(window.terms);
        let lexical=0;
        for(const word of query)if(found.has(word))
            lexical+=Math.log(1+(windows.length+1)/((documentCounts.get(word)??0)+1));
        lexical/=Math.sqrt(1+window.terms.length/45);
        return {start:window.start,end:window.end,text:window.text,sourceId:window.sourceId,lexical};
    }).sort((left,right)=>right.lexical-left.lexical||left.text.length-right.text.length||left.start-right.start).slice(0,limit);
}

export function lexicalDecision(proposition,windows) {
    const wanted=terms(proposition.proposition).join(' ');
    const negative=wanted.replace(/\b(is|are|was|were|has|have|had|does|do|did|can|could|will|would|should)\b/u,'$1 not');
    const yes=windows.find(window=>(' '+terms(window.text).join(' ')+' ').includes(' '+wanted+' '));
    const no=windows.find(window=>(' '+terms(window.text).join(' ')+' ').includes(' '+negative+' '));
    if(Boolean(yes)===Boolean(no))return {answer:'unknown',reason:yes?'conflicting-windows':'no-exact-statement',evidence:[]};
    return {answer:yes?'yes':'no',reason:'exact-lexical-statement',evidence:[yes??no]};
}
