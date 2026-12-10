import {parseSop} from '../../lib/sop.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';

export const overviewIntent='answer.topic-overview';
export const definitionIntent='answer.source-backed-definition';
const query='semantic-goal.query', task='semantic-goal.task', info='semantic-goal.info';
const clause='syntax.clause', nominal='syntax.nominal', relation='syntax.relation';
const banned=/\b(?:if|unless|except|not|never|or|instead|latest|currently|today|my|our|your|his|her|their|he|him|she|they|it|them|this|that|these|those)\b|n['’]t\b/iu;
const list=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const only=(wire,keys)=>wire && Object.keys(wire).every(key=>['id','type',...keys].includes(key));
const trimArticle=text=>text.trim().replace(/^(?:the|an?)\s+/iu,'');
const words=text=>text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)??[];
export const comparable=text=>typeof text==='string'?words(trimArticle(text)).join(' '):'';
const same=(actual,expected)=>comparable(actual)!=='' && comparable(actual)===comparable(expected);
const syntaxSlots={
    [clause]:['form','verb','auxiliary','subject','complement','discourse'],
    [nominal]:['head','dependent'],
    [relation]:['marker','from','to']
};

function completeSyntax(text,syntax) {
    const selected=typeof syntax==='string'?syntax:list(syntax).length===1?syntax[0]:null;
    if (typeof selected!=='string' || selected.length>8192) return null;
    const {wires}=parseSop(selected);
    if (!wires.length || wires.length>24 || wires.some(wire=>!syntaxSlots[wire.type]||!only(wire,syntaxSlots[wire.type])))
        return null;
    const consumed=wires.flatMap(wire=>Object.entries(wire).flatMap(([key,value])=>
        ['type','form'].includes(key)?[]:list(value).flatMap(term=>typeof term==='string'?words(term):[])));
    if (words(text).sort().join(' ')!==consumed.sort().join(' ')) return null;
    const byId=new Map(wires.map(wire=>[wire.id.$ref,wire]));
    if (byId.size!==wires.length) return null;
    const edges=wires.filter(wire=>wire.type===relation), clauses=wires.filter(wire=>wire.type===clause);
    const tops=clauses.filter(wire=>!edges.some(edge=>edge.to?.$ref===wire.id.$ref));
    if (tops.length!==1 || !['imperative','interrogative'].includes(tops[0].form)) return null;
    const root=tops[0];
    const nominalText=ref=>{
        const wire=byId.get(ref?.$ref);
        return wire?.type===nominal && typeof wire.head==='string' ? trimArticle([...list(wire.dependent),wire.head].join(' ')) : '';
    };
    const lexical=ref=>{
        const wire=byId.get(ref?.$ref);
        return wire?.type===nominal && typeof wire.head==='string' && !wire.dependent ? comparable(wire.head):'';
    };
    const subject=root.subject ? lexical(root.subject):'';
    const auxiliary=root.auxiliary ? comparable(root.auxiliary):'';
    if ((root.form==='interrogative'&&(subject!=='you'||!['do','can','could','will','would'].includes(auxiliary))) ||
        root.form==='imperative'&&(root.subject!==undefined||root.auxiliary!==undefined) ||
        root.discourse!==undefined && !list(root.discourse).every(term=>comparable(term)==='please')) return null;
    const used=new Set([root.id.$ref]);
    if(root.subject)used.add(root.subject.$ref);
    return {root,clauses,edges,wires,byId,nominalText,lexical,used,surface:words(text)};
}

function attachNominal(ref,frame) {
    const name=frame.nominalText(ref);
    if (!name || frame.used.has(ref.$ref)) return '';
    frame.used.add(ref.$ref);
    const edges=frame.edges.filter(edge=>edge.from?.$ref===ref.$ref);
    if(!edges.length)return name;
    if(edges.length!==1||comparable(edges[0].marker)!=='of')return '';
    frame.used.add(edges[0].id.$ref);
    const qualifier=attachNominal(edges[0].to,frame);
    return qualifier?name+' of '+qualifier:'';
}

function term(slot,byId,consumed) {
    if (typeof slot==='string' && !['asked','user','assistant'].includes(slot)) return slot;
    const wire=byId.get(slot?.$ref);
    if (!wire || consumed.has(wire.id.$ref) || ![query,info].includes(wire.type) ||
        !only(wire,['concept','property','name'])) return '';
    const names=list(wire.name), modifiers=list(wire.property);
    if (names.length&&(modifiers.length||wire.concept!==undefined) ||
        [...names,...modifiers].some(value=>typeof value!=='string')) return '';
    if (!names.length && typeof wire.concept!=='string') return '';
    consumed.add(wire.id.$ref);
    return names.length?names.join(' '):[...modifiers,wire.concept].join(' ');
}

function followsMarker(surface,marker,term) {
    const phrase=words(term);
    return surface.some((word,index)=>word===marker &&
        (phrase.every((item,offset)=>surface[index+offset+1]===item) ||
            ['the','a','an'].includes(surface[index+1]) &&
                phrase.every((item,offset)=>surface[index+offset+2]===item)));
}

function overview(root,byId,frame,consumed) {
    if (frame.clauses.length!==1 || root.agent!=='assistant') return null;
    const action=root.concept, roots=list(frame.root.complement);
    let semanticTopic, scope, participants;
    if (action==='know' && root.type===query && only(root,['concept','tense','agent','theme','topic']) &&
        root.tense==='present' && (root.theme==='asked')!==(root.topic==='asked')) {
        semanticTopic=term(root.theme==='asked'?root.topic:root.theme,byId,consumed);
        scope='about';
        participants=['what'];
    } else if (action==='tell' && root.type===query && only(root,['concept','agent','theme','recipient','topic']) &&
        root.theme==='user' && [undefined,'user','asked'].includes(root.recipient)) {
        semanticTopic=term(root.topic,byId,consumed);
        scope='about';
        participants=root.recipient==='asked'?['what','me']:['me'];
    } else if (action==='give'&&root.type===task&&only(root,['concept','agent','theme','recipient'])&&root.recipient==='user') {
        const goal=byId.get(root.theme?.$ref);
        if (goal?.type!==task || goal.concept!=='overview'||!only(goal,['concept','possessor'])) return null;
        consumed.add(goal.id.$ref);
        semanticTopic=term(goal.possessor,byId,consumed);
        scope='of';
        participants=['me','overview'];
    } else return null;
    if (comparable(frame.root.verb)!==action || roots.length!==participants.length) return null;
    const origin=scope==='about'?frame.root.id.$ref:roots.at(-1).$ref;
    const links=frame.edges.filter(edge=>edge.from?.$ref===origin);
    if (links.length!==1 || comparable(links[0].marker)!==scope) return null;
    if (action==='know' && root.topic==='asked' && semanticTopic &&
        frame.lexical(links[0].to)==='what' && same(frame.nominalText(roots[0]),semanticTopic) &&
        followsMarker(frame.surface,scope,semanticTopic)) {
        // Some readings attach the question word to the preposition and the
        // named argument to the clause. The visible preposition still anchors
        // the concrete semantic term, with neither argument omitted.
        frame.used.add(links[0].id.$ref);
        frame.used.add(links[0].to.$ref);
        return attachNominal(roots[0],frame);
    }
    if (roots.some((ref,i)=>comparable(frame.nominalText(ref))!==participants[i])) return null;
    roots.forEach(ref=>frame.used.add(ref.$ref));
    frame.used.add(links[0].id.$ref);
    return same(attachNominal(links[0].to,frame),semanticTopic)?semanticTopic:null;
}

function embeddedDefinition(root,byId,frame,consumed) {
    if (frame.clauses.length!==2 || root.agent!=='assistant' ||
        !['know','tell','explain'].includes(root.concept) || ![task,query].includes(root.type) ||
        !only(root,['concept','agent','theme','recipient','polarity','tense']) ||
        (root.polarity!==undefined && (root.concept!=='know'||root.polarity!=='asked')) ||
        (root.tense!==undefined&&root.tense!=='present') || ![undefined,'user'].includes(root.recipient) ||
        comparable(frame.root.verb)!==root.concept) return null;
    const recipients=list(frame.root.complement);
    if (recipients.length>1 || recipients.some(ref=>frame.lexical(ref)!=='me') ||
        (root.recipient==='user')!==(recipients.length===1)) return null;
    recipients.forEach(ref=>frame.used.add(ref.$ref));
    const edges=frame.edges.filter(edge=>edge.from?.$ref===frame.root.id.$ref);
    if(edges.length!==1||edges[0].marker!==undefined)return null;
    const inner=frame.byId.get(edges[0].to?.$ref);
    if(inner?.type!==clause||inner.form!=='declarative'||inner.auxiliary||inner.discourse)return null;
    frame.used.add(edges[0].id.$ref);
    frame.used.add(inner.id.$ref);
    const predicate=comparable(inner.verb), operands=[inner.subject,...list(inner.complement)].filter(Boolean);
    let lexicalTerm, targetNominal;
    if(['is','are'].includes(predicate)) {
        if(operands.length!==2 || operands.filter(ref=>frame.lexical(ref)==='what').length!==1)return null;
        const target=operands.find(ref=>frame.lexical(ref)!=='what');
        targetNominal=frame.byId.get(target.$ref);
        if (list(targetNominal?.dependent).some(value=>['a','an','the'].includes(comparable(value))))
            frame.partOfSpeech='noun';
        frame.used.add(operands.find(ref=>frame.lexical(ref)==='what').$ref);
        lexicalTerm=attachNominal(target,frame);
    } else if (predicate==='means') {
        const subject=frame.byId.get(inner.subject?.$ref);
        if(subject?.type!==nominal)return null;
        const embedded=list(subject.dependent).filter(value=>comparable(value)==='what');
        const requested=list(inner.complement);
        if(embedded.length===1&&!requested.length) {
            lexicalTerm=[...list(subject.dependent).filter(v=>comparable(v)!=='what'),subject.head].join(' ');
        } else if(!embedded.length&&requested.length===1&&frame.lexical(requested[0])==='what') {
            frame.used.add(requested[0].$ref);
            lexicalTerm=frame.nominalText(inner.subject);
        } else return null;
        frame.used.add(subject.id.$ref);
    } else return null;
    let semanticTerm=term(root.theme,byId,consumed);
    if (!semanticTerm && predicate==='is' && targetNominal?.type===nominal &&
        list(targetNominal.dependent).length===1 &&
        ['a','an'].includes(comparable(list(targetNominal.dependent)[0]))) {
        const shortened=byId.get(root.theme?.$ref), head=comparable(targetNominal.head);
        if (shortened?.type===query&&only(shortened,['concept','quantity'])&&shortened.quantity==='several'&&
            typeof shortened.concept==='string'&&/^[\p{L}]+s$/u.test(head)&&head===comparable(shortened.concept)+'s') {
            consumed.add(shortened.id.$ref);
            semanticTerm=lexicalTerm;
            frame.semanticMismatch={semanticConcept:shortened.concept,semanticQuantity:'several',
                surfaceTerm:lexicalTerm,surfaceNumber:'singular'};
        }
    }
    if (!semanticTerm && predicate==='means') {
        const innerGoal=byId.get(root.theme?.$ref);
        if(innerGoal?.type!==query)return null;
        if(innerGoal.concept==='mean'&&innerGoal.theme==='asked'&&only(innerGoal,['concept','theme','agent','tense']) &&
            [undefined,'present'].includes(innerGoal.tense)) {
            consumed.add(innerGoal.id.$ref);
            semanticTerm=term(innerGoal.agent,byId,consumed);
        } else if(only(innerGoal,['concept','property'])) {
            const marker=byId.get(innerGoal.property?.$ref);
            if(marker?.type===query&&marker.concept==='mean'&&only(marker,['concept','tense'])&&
                [undefined,'present'].includes(marker.tense)) {
                consumed.add(innerGoal.id.$ref);
                consumed.add(marker.id.$ref);
                semanticTerm=innerGoal.concept;
            }
        }
    }
    return same(lexicalTerm,semanticTerm)?lexicalTerm:null;
}

function explicitMeaning(root,byId,consumed) {
    if(root.concept==='know'&&root.type===query&&root.agent==='assistant'&&root.tense==='present'&&
        root.theme==='asked'&&only(root,['concept','tense','agent','theme','topic']))
        return {topic:term(root.topic,byId,consumed),definition:false};
    if(root.concept==='tell'&&root.type===query&&root.agent==='assistant'&&root.theme==='user'&&
        [undefined,'user','asked'].includes(root.recipient)&&only(root,['concept','agent','theme','recipient','topic']))
        return {topic:term(root.topic,byId,consumed),definition:false};
    if(root.concept==='give'&&root.type===task&&root.agent==='assistant'&&root.recipient==='user'&&
        only(root,['concept','agent','theme','recipient'])) {
        const requested=byId.get(root.theme?.$ref);
        if(requested?.type===task&&requested.concept==='overview'&&only(requested,['concept','possessor'])) {
            consumed.add(requested.id.$ref);
            return {topic:term(requested.possessor,byId,consumed),definition:false};
        }
    }
    if(root.concept==='define'&&root.type===task&&root.agent==='assistant'&&only(root,['concept','agent','theme']))
        return {topic:term(root.theme,byId,consumed),definition:true};
    if(root.concept==='mean'&&root.type===query&&root.theme==='asked'&&[undefined,'present'].includes(root.tense)&&
        only(root,['concept','tense','agent','theme']))
        return {topic:term(root.agent,byId,consumed),definition:true};
    return null;
}

function plan(sop,topic,definition,projection,availableIntents,partOfSpeech) {
    if (!topic||topic.length>100||!words(topic).length||words(topic).length>12||banned.test(topic))return null;
    const intent=definition?definitionIntent:overviewIntent;
    if(!availableIntents?.has(intent))return null;
    return {status:'grounded',reference:true,intent,
        requestText:cognitiveRequest(intent,definition?{word:topic,...(partOfSpeech&&{partOfSpeech})}:{topic}),
        evidence:{originalSemanticGoal:sop,projection,topic}};
}

/** Project a fully witnessed informational speech act into the native read agenda. */
export function lowerReferenceRequest(sop,{text,syntax,wholeQuestion,sourceId,allowSyntax=true,availableIntents}={}) {
    if (!wholeQuestion || sourceId!==undefined || typeof text!=='string' || text.length>500 ||
        !/^[^.!?;\r\n]+[.!?]?$/u.test(text.trim()) || banned.test(text) || typeof sop!=='string' || sop.length>8192)
        return null;
    const checked=checkSemanticGoal(sop);
    if(!checked.ok)return null;
    try {
        const {wires}=parseSop(sop), root=wires[0], byId=new Map(wires.map(wire=>[wire.id.$ref,wire]));
        const consumed=new Set([root.id.$ref]);
        const explicit=explicitMeaning(root,byId,consumed);
        if(explicit&&consumed.size===wires.length)
            return plan(sop,explicit.topic,explicit.definition,'semantic',availableIntents);
        if(!allowSyntax)return null;
        const frame=completeSyntax(text,syntax), used=new Set([root.id.$ref]);
        if(!frame)return null;
        const definition=frame.clauses.length===2;
        const topic=(definition?embeddedDefinition:overview)(root,byId,frame,used);
        if(used.size!==wires.length||frame.used.size!==frame.wires.length)return null;
        const projected=plan(sop,topic,definition,'syntax-assisted',availableIntents,frame.partOfSpeech);
        return projected && frame.semanticMismatch ? {...projected,evidence:{...projected.evidence,
            semanticMismatch:frame.semanticMismatch}} : projected;
    } catch {return null;}
}
