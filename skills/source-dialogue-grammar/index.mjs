import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop,serializeCircuit} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {cognitiveResult} from '../../tools/default/catalog.mjs';
import {extractTool,searchTool} from '../evidence-qa/index.mjs';
import {groundPassageQuestion,verifyTool} from '../evidence-qa/ground.mjs';
import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';
import {array,normalized as norm} from './grammar.mjs';

const clause = 'syntax.clause', nominal = 'syntax.nominal', relation = 'syntax.relation';
const query = 'semantic-goal.query', suggestion = 'semantic-goal.suggestion';
const skills = [searchTool,extractTool,verifyTool];
const proper = /^\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*){1,3}$/u;
const blocking = /\b(?:never|not|without|except|unless|before|until|if|now|today|will|might|could)\b/iu;
const ref = id=>({$ref:id});
const normalizedSurface = text=>norm(text).replace(/\s*\?$/u,'?');
const only = (wire,fields)=>Boolean(wire && Object.keys(wire).every(key=>['id','type',...fields].includes(key)));
const lookup = (rows,term)=>rows.find(row=>row.id.$ref===term?.$ref);
const nameOf = wire=>array(wire?.name).join(' ');
const stripArticle = text=>text.replace(/^the /iu,'');
const quote = text=>text.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
const one = values=>values.length===1 ? values[0] : null;

function nominalText(wire) {
    return wire?.type===nominal && only(wire,['dependent','head']) &&
        typeof wire.head==='string' && array(wire.dependent).every(word=>typeof word==='string')
        ? [...array(wire.dependent),wire.head].join(' ') : '';
}

function syntaxFrame(grammar,text,syntax) {
    if (typeof text!=='string' || typeof syntax!=='string' || text.length>240 || syntax.length>4096 ||
        !/^[\p{L}\p{M}\p{N}'’\- ]+\?$/u.test(text.trim()) || blocking.test(text)) return null;
    const rows = parseSop(syntax).wires;
    const main = one(rows.filter(row=>row.type===clause));
    if (!main) return null;
    const marker = norm(main.discourse);
    if (marker && !grammar.leads.some(entry=>entry.text.startsWith(marker+' '))) return null;

    if (main.form==='fragment' || main.form==='interrogative' && !main.verb) {
        const edge = one(rows.filter(row=>row.type===relation));
        const head = nominalText(lookup(rows,main.complement??main.subject));
        const replacement = nominalText(lookup(rows,edge?.to));
        if (rows.length!==4 || !only(main,['form','discourse','subject','complement']) ||
            !only(edge,['marker','from','to']) || edge.from?.$ref!==main.id.$ref ||
            norm(edge.marker)!=='about' || !proper.test(replacement) ||
            !['what','how'].includes(norm(head))) return null;
        const lead = grammar.leads.find(row=>row.text===[marker,norm(head),'about'].filter(Boolean).join(' '));
        if (!lead || normalizedSurface(text)!==lead.text+' '+norm(replacement)+'?') return null;
        return {act:'replace-actor',replacement,license:lead};
    }

    if (main.form!=='interrogative' || !only(main,['form','discourse','modifier','auxiliary','verb','subject','complement']) ||
        !/^[\p{L}]{2,28}$/u.test(main.verb??'')) return null;
    const actor = nominalText(lookup(rows,main.subject));
    const complements = array(main.complement).map(term=>nominalText(lookup(rows,term)));
    if (!actor || complements.some(term=>!term) || rows.length!==complements.length+2) return null;
    const temporalRequest = /^(?:what|which) (day|month)$/u.exec(norm(complements[0]));
    const temporal = temporalRequest && grammar.temporal.find(rule=>rule.head===temporalRequest[1]);
    const subjectWh = norm(actor)==='who';
    const whWord = temporal ? 'when' : subjectWh ? 'who' : norm(main.modifier);
    const wh = grammar.wh.find(row=>row.text===whWord);
    const theme = temporal ? complements[1] : complements[0];
    const prefix = temporal ? complements[0] : whWord;
    if (!wh || !theme || complements.length!==(temporal?2:1) || (temporal && main.modifier!==undefined) ||
        (subjectWh ? main.auxiliary!==undefined : norm(main.auxiliary)!=='did')) return null;
    if (normalizedSurface(text)!==norm([marker,prefix,main.auxiliary,subjectWh?'':actor,main.verb,theme].filter(Boolean).join(' '))+'?') return null;
    return {act:temporal?'explicit-time':'source-question',wh:whWord,actor,subjectWh,theme,verb:norm(main.verb),
        license:temporal?.frame??wh,temporal,pronoun:grammar.pronouns.find(row=>row.text===norm(actor))};
}

function semanticFrame(sop,frame) {
    if (typeof sop!=='string' || sop.length>4096 || !checkSemanticGoal(sop).ok) return null;
    const rows = parseSop(sop).wires;
    const main = rows[0];
    if (!main || !only(main,['concept','tense','agent','theme','location','time','topic','recipient']) ||
        rows.slice(1).some(row=>row.type!==query || !only(row,['name','concept','property','quantity','animacy','gender']))) return null;
    if (frame.act==='replace-actor') {
        if (main.type!==suggestion || nameOf(lookup(rows,main.topic))!==frame.replacement) return null;
    } else if (main.type!==query || main.topic!==undefined || (frame.temporal
        ? main.recipient!==frame.temporal.head && main.time!=='asked'
        : main.recipient!==undefined || main[{who:'agent',where:'location',when:'time'}[frame.wh]]!=='asked')) return null;
    return {main,actor:nameOf(lookup(rows,main.agent))};
}

function sentences(text) {
    return [...text.matchAll(/[^.!?]+[.!?]?/gu)].map(match=>{
        const value = match[0].trim(), start = match.index+match[0].indexOf(value);
        return {text:value,start,end:start+value.length};
    }).filter(row=>row.text);
}
function sourceEvent(rows,name,frame,lemma,grammar) {
    const past = lemma.endsWith('e') ? lemma+'d' : lemma+'ed';
    const yPast = /[^aeiou]y$/u.test(lemma) ? lemma.slice(0,-1)+'ied' : past;
    const doubled = /[^aeiou][aeiou][b-df-hj-np-tv-z]$/u.test(lemma) ? lemma+lemma.at(-1)+'ed' : past;
    const forms = new Set([lemma,past,yPast,doubled,...(grammar.irregular.get(lemma)??[])]);
    if (!forms.has(frame.verb)) return null;
    const verbs = [...forms].map(quote);
    const pattern = new RegExp('^(?:the )?'+quote(name)+'\x20(?:'+verbs.join('|')+')\x20'+quote(frame.theme)+'(?=\\s|[.!?,]|$)','iu');
    const matching = rows.flatMap(row=>{
        const lead = pattern.exec(row.text);
        return lead && !blocking.test(row.text) && !/[;:]/u.test(row.text) ? [{...row,qualifier:row.text.slice(lead[0].length)}] : [];
    });
    return one(matching);
}
function agreement(rows,name,pronoun,grammar) {
    const owners = new Set();
    for (let index=1;index<rows.length;index++) {
        const prior = rows[index-1].text;
        const actor = /^(?:The )?(\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*){1,3})\s/u.exec(prior)?.[1];
        if (!actor) continue;
        const subject = norm(rows[index].text).split(' ')[0];
        const pronounRule = grammar.pronouns.find(row=>row.text===subject);
        if (!pronounRule) continue;
        const rest = prior.slice(prior.indexOf(actor)+actor.length);
        const named = [...rest.matchAll(/\p{Lu}[\p{Ll}\p{M}]+(?: \p{Lu}[\p{Ll}\p{M}]+)+/gu)];
        // A grammatical person pronoun cannot refer to a named place in a literal locative qualifier.
        if (named.some(match=>!['m','f'].includes(pronounRule.gender) ||
            !/\b(?:at|in|near|inside|outside)\s+$/iu.test(rest.slice(0,match.index)))) continue;
        owners.add(actor+'\n'+subject);
    }
    return [...owners].filter(row=>row.endsWith('\n'+pronoun)).length===1 &&
        [...owners].filter(row=>row.startsWith(name+'\n')).length===1 && owners.has(name+'\n'+pronoun);
}

function receipt(response,source) {
    const observation = response?.observation, result = response?.result;
    const proof = observation?.value?.citations?.[0], input = observation?.input;
    if (response?.status!=='solved' || observation?.tool!==verifyTool || observation.status!=='ok' ||
        observation.epistemic!=='observed' || !observation.complete || !observation.usable || input?.originalGoals!==undefined ||
        observation.value.citations.length!==1 || proof?.id!==source.id || proof.sourceType!=='user' || proof.text!==source.text ||
        !Number.isSafeInteger(proof.start) || !Number.isSafeInteger(proof.end) || proof.start<0 ||
        proof.end>source.text.length || proof.start>=proof.end ||
        source.text.slice(proof.start,proof.end)!==observation.value.answer ||
        !observation.evidence?.some(item=>stableKey(item)===stableKey(proof)) ||
        !result?.executionId || result.calls?.length!==skills.length ||
        !result.calls.every((call,index)=>call.handler===skills[index] && call.tool===skills[index] &&
            stableKey(call.args.input)===stableKey(input) &&
            result.observations?.some(item=>item.operation===call.operation && item.tool===call.tool)) ||
        stableKey(cognitiveResult(result,verifyTool))!==stableKey(observation)) return null;
    return {input,proof,answer:observation.value.answer,executionId:result.executionId};
}

function explicit(frame,name,lemma) {
    const text = frame.wh[0].toUpperCase()+frame.wh.slice(1)+' did '+name+' '+lemma+' '+frame.theme+'?';
    const syntax = serializeCircuit([
        {id:ref('question'),type:clause,form:'interrogative',modifier:frame.wh,auxiliary:'did',verb:lemma,
            subject:ref('actor'),complement:ref('object')},
        {id:ref('actor'),type:nominal,head:name},
        {id:ref('object'),type:nominal,head:frame.theme},
    ]).trim();
    const sop = emitSemantic([
        {id:ref('question'),type:query,concept:lemma,agent:ref('actor'),[frame.wh==='where'?'location':'time']:'asked'},
        {id:ref('actor'),type:query,name:name.split(' ')},
    ]);
    return {text,syntax,sop};
}

function compatibleSpan(window,frame,proof,answer,grammar) {
    const key = norm(answer);
    const temporal = grammar.temporal.find(rule=>rule.terms.has(key));
    // Single-role observations must start in the event qualifier at its prepositional boundary.
    const sourceOffset = window.end-window.qualifier.length;
    const before = window.qualifier.slice(0,proof.start-sourceOffset);
    if (proof.start<sourceOffset || proof.end<proof.start || frame.temporal && temporal?.topic!==frame.temporal.topic)
        return false;
    const after = window.qualifier.slice(proof.end-sourceOffset);
    if (!/^(?:[.,!?]|$|\s+(?:at|in|on|by|near|for)\s)/iu.test(after)) return false;
    if (frame.wh==='where') return !temporal && proper.test(answer) && /\b(?:at|in|near|inside|outside)\s+$/iu.test(before);
    if (!temporal) return !frame.temporal && /^\d{4}$/u.test(key) && /\bin\s+$/iu.test(before);
    return (temporal.topic==='weekday'?/\bon\s+$/iu:/\bin\s+$/iu).test(before);
}
const miss = reason=>({status:'unmatched',reason});
const stopped = reason=>({status:'abstained',reason});

export function createSourceDialogue({grammar,readingSource,reader}) {
    let prior, pending;
    function observe({turn,response,selectionEligible}={}) {
        prior = pending = undefined;
        if (selectionEligible!==true || !Number.isSafeInteger(turn)) return;
        try {
            const source = selectedReadingSource(readingSource,response?.observation?.input?.sourceId);
            const previous = source && receipt(response,source);
            if (!previous) return;
            const frame = syntaxFrame(grammar,previous.input.text,previous.input.syntax);
            const semantic = frame && semanticFrame(previous.input.sop,frame);
            if (!semantic || frame.act!=='source-question') return;
            const name = stripArticle(frame.subjectWh?previous.answer:frame.actor);
            const lemma = semantic.main.concept;
            if (!proper.test(name) || typeof lemma!=='string' || (semantic.actor && name!==semantic.actor)) return;
            const rows = sentences(source.text);
            const event = sourceEvent(rows,name,frame,lemma,grammar);
            if (!event || previous.proof.start<event.start || previous.proof.end>event.end ||
                frame.subjectWh && previous.proof.start!==event.start) return;
            prior = {turn,source,frame,lemma,name,rows,previous};
        } catch { /* Invalid observations cannot become antecedents. */ }
    }
    function ground({turn,text,syntax,goals,sourceId,unread,error}={}) {
        pending = undefined;
        if (error || goals?.length!==1 || syntax?.length!==1 || !Array.isArray(unread) || unread.length)
            return miss('reading-ineligible');
        try {
            let frame = syntaxFrame(grammar,text,syntax[0]);
            const semantic = frame && semanticFrame(goals[0]?.sop,frame);
            if (!semantic) return miss('unsupported-frame');
            const active = prior;
            if (!active || turn!==active.turn+1 || selectedReadingSource(readingSource,sourceId)!==active.source)
                return miss('missing-receipt');
            let name = active.name, lemma = semantic.main.concept;
            const provenance = [frame.license];
            if (frame.act==='replace-actor') {
                if (active.frame.subjectWh || semantic.actor!==name || name===frame.replacement || lemma!==active.lemma ||
                    semantic.main[active.frame.wh==='when'?'time':'location']!=='asked') return miss('changed-prior-role');
                name = frame.replacement;
                frame = active.frame;
            } else {
                if (frame.subjectWh || !frame.pronoun || (semantic.actor && semantic.actor!==name) ||
                    !agreement(active.rows,name,frame.pronoun.text,grammar)) return miss('ambiguous-pronoun');
                provenance.push(frame.pronoun);
                if (frame.temporal) {
                    if (lemma!==active.lemma || norm(frame.theme)!==norm(active.frame.theme)) return miss('changed-temporal-event');
                    provenance.push(frame.temporal.part,frame.temporal.fixed,frame.temporal.lex);
                }
            }
            if (!['when','where'].includes(frame.wh) || !/^[\p{L}]{2,28}$/u.test(lemma)) return miss('unsupported-role');
            const window = sourceEvent(active.rows,name,frame,lemma,grammar);
            if (!window) return miss('nonunique-event');
            const input = explicit(frame,name,lemma);
            const plan = groundPassageQuestion(input.sop,{text:input.text,syntax:[input.syntax],sourceId});
            if (plan.status!=='grounded') return miss('rejected-rewrite');
            plan.skill = 'source-dialogue-grammar';
            plan.evidence = {...plan.evidence,originalText:text,originalSyntax:syntax[0],previousExecution:active.previous.executionId,
                grammar:provenance.map(row=>({id:row.id.$ref,source:row['core.source']}))};
            pending = {plan,window,frame,turn,input:{...input,sourceId},source:active.source};
            return plan;
        } catch {return miss('invalid-reading');}
    }
    async function answer(request,options) {
        const active = pending;
        if (!active || request.question!==active.input.text) return reader.answer(request,options);
        const {source,window,frame} = active;
        const current = ()=>pending===active && selectedReadingSource(readingSource,source.id)===source;
        if (!current() || request.passages?.length!==1 || request.passages[0]!==source) return stopped('source-changed');
        const result = await reader.answer(request,options);
        if (!current()) return stopped('source-changed');
        if (result.status!=='answered') return result;
        const proof = result.evidence;
        if (proof?.passageId!==source.id || !Number.isSafeInteger(proof.start) || !Number.isSafeInteger(proof.end) ||
            proof.start<window.start || proof.end>window.end || proof.start>=proof.end ||
            source.text.slice(proof.start,proof.end)!==result.answer ||
            !compatibleSpan(window,frame,proof,result.answer,grammar)) return stopped('span-role-mismatch');
        return result;
    }
    function validate({plan,turn,response}={}) {
        if (!pending || pending.plan!==plan || pending.turn!==turn ||
            selectedReadingSource(readingSource,pending.source.id)!==pending.source) return false;
        try {
            const verified = receipt(response,pending.source);
            return Boolean(verified && stableKey(verified.input)===stableKey(pending.input) &&
                verified.proof.start>=pending.window.start && verified.proof.end<=pending.window.end &&
                compatibleSpan(pending.window,pending.frame,verified.proof,verified.answer,grammar));
        } catch {return false;}
    }
    return {observe,ground,answer,validate};
}
