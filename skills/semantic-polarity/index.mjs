import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';

const query='semantic-goal.query', info='semantic-goal.info';
const roles=new Set(['agent','theme','recipient','possessor','whole','location','time','source',
    'destination','instrument','accompanier','topic']);
const scopes=new Set(['all','every','each','some','any','none','no','both','only','few','many','most',
    'never','always','usually','today','tomorrow','yesterday','currently','now','next','last',
    'if','unless','except','or','either','neither','zero','one','two','three','four','five','six',
    'seven','eight','nine','ten','eleven','twelve','hundred','thousand','million','billion']);
const unresolvedTerms=new Set(['i','me','we','us','you','he','him','she','her','it','they','them','this','that',
    'these','those','someone','anyone','something']);
const articles=new Set(['the','a','an']);
const copula=new Set(['be','am','is','are','was','were']);
const auxiliaryTense=new Map([['do','present'],['does','present'],['did','past'],['will','future'],
    ['has','present'],['have','present'],['had','past'],['is','present'],['are','present'],['am','present'],
    ['was','past'],['were','past']]);
const normalize=value=>typeof value==='string'?value.normalize('NFC').trim().toLowerCase().replace(/\s+/gu,' '):'';
const list=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const enough=value=>typeof value==='string'&&value.length>0;
const terms=value=>normalize(value).replaceAll('’',"'").match(/[\p{L}\p{M}\p{N}]+|n't/gu)??[];
const only=(object,fields)=>object && Object.keys(object).every(key=>key==='id'||key==='type'||fields.includes(key));
const unresolved=(reason,evidence=[])=>({status:'undetermined',reason,evidence});
const segmenter=new Intl.Segmenter('en',{granularity:'sentence'});

function projectGoal(sop,question) {
    if (!enough(sop)||sop.length>8192) return null;
    const checked=checkSemanticGoal(sop), root=checked.wires[0];
    if (!checked.ok || root?.type!==(question?query:info) || !enough(root.attrs.concept) ||
        !['past','present','future'].includes(root.attrs.tense) ||
        (question ? root.attrs.polarity!=='asked' : root.attrs.polarity!==undefined&&root.attrs.polarity!=='negative')) return null;
    const byId=new Map(checked.wires.map(wire=>[wire.id,wire])), used=new Set([root.id]);
    const participants=new Map();
    if (new Set(root.slots.map(slot=>slot.key)).size!==root.slots.length) return null;
    for (const slot of root.slots) {
        if (['concept','tense','polarity','aspect'].includes(slot.key)) continue;
        if (!roles.has(slot.key) || participants.has(slot.key)) return null;
        let value;
        if (slot.kind==='integer' && slot.key==='time') value={kind:'integer',value:slot.value};
        if (slot.kind==='string') value={kind:'nominal',value:normalize(slot.value)};
        if (slot.kind==='ref') {
            const node=byId.get(slot.value.$ref);
            if (!node || used.has(node.id) || ![query,info].includes(node.type) ||
                node.slots.some(term=>!['concept','name','property'].includes(term.key)||term.kind!=='string')) return null;
            if (node.slots.filter(term=>term.key==='concept').length>1) return null;
            const names=node.slots.filter(term=>term.key==='name').map(term=>term.value);
            const qualifiers=node.slots.filter(term=>term.key==='property').map(term=>term.value);
            if (names.length && (qualifiers.length || node.attrs.concept!==undefined)) return null;
            const label=normalize(names.length?names.join(' '):[...qualifiers,node.attrs.concept].join(' '));
            value={kind:'nominal',value:label};
            used.add(node.id);
        }
        if (!value || value.value==='' || value.kind==='nominal'&&terms(value.value).some(term=>unresolvedTerms.has(term)))
            return null;
        participants.set(slot.key,value);
    }
    if (!participants.size || used.size!==byId.size) return null;
    return {negative:root.attrs.polarity==='negative',predicate:normalize(root.attrs.concept),tense:root.attrs.tense,
        aspect:list(root.attrs.aspect).sort(),roles:Object.fromEntries([...participants].sort(([a],[b])=>a.localeCompare(b)))};
}

function compatiblePredicate(surface,predicate) {
    if (surface===predicate) return true;
    if (!/^[a-z]+$/u.test(predicate)) return false;
    const inflections=[predicate+'s',predicate+'es',predicate+'ed',predicate+'ing'];
    if (predicate.endsWith('e')) inflections.push(predicate+'d',predicate.slice(0,-1)+'ing');
    if (/[^aeiou]y$/u.test(predicate)) inflections.push(predicate.slice(0,-1)+'ies',predicate.slice(0,-1)+'ied');
    return inflections.includes(surface);
}

function checkSyntax(text,syntax,meaning,question) {
    if (!Array.isArray(syntax) || syntax.length!==1 || !enough(syntax[0])||syntax[0].length>8192 ||
        !enough(text) || /["“”«»;:\n]/u.test(text) || !question&&/\?/u.test(text) ||
        terms(text).some(term=>scopes.has(term)||/^\p{N}+$/u.test(term))) return null;
    try {
        const {wires}=parseSop(syntax[0]), byId=new Map(wires.map(wire=>[wire.id.$ref,wire]));
        const clauses=wires.filter(wire=>wire.type==='syntax.clause');
        if (byId.size!==wires.length || clauses.length!==1) return null;
        const [clause]=clauses, verb=normalize(clause.verb), aux=normalize(clause.auxiliary);
        if (clause.form!==(question?'interrogative':'declarative') || !verb ||
            !only(clause,['form','verb','auxiliary','subject','complement','negation','modifier'])) return null;
        const negation=list(clause.negation).map(normalize);
        if (meaning.negative ? negation.length!==1||!['not',"n't"].includes(negation[0]) : negation.length!==0)
            return null;
        if (aux && auxiliaryTense.get(aux)!==meaning.tense) return null;
        if (copula.has(verb) && !aux && auxiliaryTense.get(verb)!==meaning.tense) return null;
        const tokens=wires.flatMap(wire=>Object.entries(wire).flatMap(([role,value])=>
            ['type','form'].includes(role)?[]:list(value).flatMap(term=>typeof term==='string'?terms(term):[])));
        if (stableKey(tokens.sort())!==stableKey(terms(text).sort())) return null;
        const original=terms(text), covered=new Set();
        function locate(words) {
            const parts=terms(words);
            if (!parts.length) return null;
            const positions=original.map((_,index)=>index)
                .filter(index=>parts.every((part,offset)=>original[index+offset]===part));
            if (positions.length!==1) return null;
            const start=positions[0], end=start+parts.length;
            for (let index=start;index<end;index++) {
                if (covered.has(index)) return null;
                covered.add(index);
            }
            return {start,end};
        }
        const verbal=locate(verb), auxiliary=aux?locate(aux):null, negated=negation.length?locate(negation[0]):null;
        if (!verbal || aux&&!auxiliary || negation.length&&!negated) return null;
        const used=new Set([clause.id.$ref]), seenRoles=new Set(), witnesses={};
        function nominal(ref, marker='') {
            const row=byId.get(ref?.$ref);
            if (row?.type!=='syntax.nominal'||!only(row,['head','dependent'])||
                !enough(row.head) || !list(row.dependent).every(enough) || used.has(row.id.$ref)) return null;
            const parts=[...list(row.dependent).map(normalize),normalize(row.head)];
            const position=locate([marker,...parts].filter(Boolean).join(' '));
            if (!position) return null;
            const article=articles.has(parts[0])?parts.shift():null;
            used.add(row.id.$ref);
            return {id:row.id.$ref,label:parts.join(' '),article,...position};
        }
        function record(role,term) {
            if (!term || seenRoles.has(role) || String(meaning.roles[role]?.value)!==term.label) return false;
            seenRoles.add(role);
            witnesses[role]={article:term.article};
            return true;
        }
        const subject=nominal(clause.subject);
        const subjectRole=Object.hasOwn(meaning.roles,'agent')?'agent':'theme';
        if (!record(subjectRole,subject)) return null;
        const copular=copula.has(verb) && !aux && subjectRole==='theme';
        if (question ? (auxiliary??verbal).end>subject.start || auxiliary&&subject.end>verbal.start :
            subject.end>(auxiliary??verbal).start || auxiliary&&auxiliary.end>verbal.start) return null;
        if (negated && (question || negated.start<(auxiliary??verbal).end ||
            auxiliary && negated.end>verbal.start)) return null;
        const complements=list(clause.complement);
        if (complements.length>1) return null;
        const object=complements.length===1?nominal(complements[0]):null;
        if (complements.length&&(!object||object.start<Math.max(verbal.end,subject.end,negated?.end??0))) return null;
        const modifiers=list(clause.modifier).map(normalize);
        if(copular) {
            if (object ? object.label!==meaning.predicate || modifiers.length :
                modifiers.length!==1 || modifiers[0]!==meaning.predicate) return null;
            if (!object) {
                const predicate=locate(modifiers[0]);
                if (!predicate || predicate.start<Math.max(verbal.end,subject.end,negated?.end??0)) return null;
            }
            witnesses.predicate={article:object?.article??null};
        } else if (!compatiblePredicate(verb,meaning.predicate) || modifiers.length ||
            object && !record('theme',object)) return null;
        for (const edge of wires.filter(wire=>wire.type==='syntax.relation')) {
            if (!only(edge,['marker','from','to']) || !enough(edge.marker)) return null;
            const marker=normalize(edge.marker), from=edge.from?.$ref, term=nominal(edge.to,marker);
            if (!term || term.start<Math.max(subject.end,verbal.end,object?.end??0)) return null;
            const domain=from===clause.id.$ref?['location','time','source','destination','instrument','accompanier','topic','recipient']:
                from===object?.id&&marker==='of'?['possessor','whole']:[];
            const options=domain.filter(role=>!seenRoles.has(role) && String(meaning.roles[role]?.value)===term.label);
            if (options.length!==1 || !record(options[0],term)) return null;
            witnesses[options[0]].marker=marker;
            used.add(edge.id.$ref);
        }
        if (covered.size!==original.length || used.size!==wires.length || seenRoles.size!==Object.keys(meaning.roles).length) return null;
        return witnesses;
    } catch {
        return null;
    }
}

function read(row,text,question=false) {
    if (!Array.isArray(row?.unread) || row.unread.length || row.error) return null;
    const meaning=projectGoal(row.sop,question);
    const syntax=meaning && checkSyntax(text,row.syntax,meaning,question);
    if (!syntax) return null;
    const {negative,...proposition}=meaning;
    return {negative,proposition,key:stableKey({proposition,syntax})};
}

/** Retain locally matched sentences even when a document verdict is unavailable. */
export function proveSemanticPolarity({source,question,assertions}={}) {
    if (!enough(source?.id) || !enough(source.text) || source.text.length>12_000 ||
        !Array.isArray(assertions) || !assertions.length || assertions.length>32 ||
        !enough(question?.text) || question.text.length>900) return unresolved('invalid-input');
    const asked=read(question,question.text,true);
    if (!asked) return unresolved('unsupported-question');
    const sentences=new Map([...segmenter.segment(source.text)].filter(row=>row.segment.trim()).map(row=>{
        const start=row.index+row.segment.search(/\S/u), text=row.segment.trim();
        return [start,{text,end:start+text.length}];
    }));
    const readings=new Map();
    let malformed=false;
    for (const row of assertions) {
        const sentence=sentences.get(row?.start);
        if (!sentence || sentence.end!==row.end || row.text!==undefined && row.text!==sentence.text || readings.has(row.start)) {
            malformed=true;
            if (sentence) readings.set(row.start,null);
            continue;
        }
        readings.set(row.start,row);
    }
    const evidence=[];
    let unsupported=false;
    for (const [start,{text,end}] of sentences) {
        const row=readings.get(start);
        if (!row) continue;
        const observed=read(row,text);
        unsupported ||= !observed;
        if (observed?.key===asked.key) evidence.push({
            sentenceId:source.id+'#'+start+'-'+end,sourceId:source.id,start,end,text,sop:row.sop,
            negative:observed.negative,status:observed.negative?'contradicted':'supported'
        });
    }
    if (new Set(evidence.map(row=>row.negative)).size>1) return unresolved('contradictory-source',evidence);
    if (malformed || [...sentences.keys()].some(start=>!readings.get(start)))
        return unresolved('incomplete-source-coverage',evidence);
    if (unsupported) return unresolved('unsupported-source-assertion',evidence);
    if (!evidence.length) return unresolved('no-identical-proposition');
    const status=evidence[0].status;
    return {status,type:'source-semantic-polarity',answer:status==='contradicted'?'no':'yes',
        proposition:asked.proposition,evidence};
}
