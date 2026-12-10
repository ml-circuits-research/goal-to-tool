import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop, serializeCircuit} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {cognitiveResult} from '../../tools/default/catalog.mjs';
import {extractTool, searchTool} from '../evidence-qa/index.mjs';
import {groundPassageQuestion, verifyTool} from '../evidence-qa/ground.mjs';
import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';

const clauses = 'syntax.clause', nominal = 'syntax.nominal', query = 'semantic-goal.query';
const whWords = new Set(['who','when','where','what']);
const pronouns = new Set(['he','she','they','it']);
const verifiedTools = [searchTool, extractTool, verifyTool];
const unsafe = /\b(?:not|never|unless|except|only|if|now|today|currently)\b/iu;
const proper = /^\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*){1,4}$/u;
const relatives = /\b(?:who|whom|whose|when|where|what|which|that)\b/iu;
const auxiliaries = new Set(['am','is','are','was','were','be','been','do','does','did','have','has','had','will','would']);
const irregular = new Map([['go',['went','gone']],['write',['wrote','written']],['take',['took','taken']],
    ['find',['found']],['meet',['met']],['make',['made']],['get',['got','gotten']],['see',['saw','seen']],
    ['hold',['held']],['win',['won']],['leave',['left']],['drive',['drove','driven']]]);
const slotFor = {who:'agent',when:'time',where:'location',what:'theme'};
const ref = id => ({$ref:id});
const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const lex = value => value.toLowerCase().match(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu) ?? [];
const key = value => lex(value).join(' ');
const only = (wire, fields) => Object.keys(wire).every(field => ['id','type',...fields].includes(field));
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
const cleanName = value => value.trim().replace(/^the\s+/iu,'');
const validTurn = turn => Number.isSafeInteger(turn) && turn > 0;

function checkQuery(sop) {
    if (typeof sop !== 'string' || sop.length > 4096 || !checkSemanticGoal(sop).ok) return false;
    const {wires} = parseSop(sop);
    return wires[0]?.type === query && wires.every(wire => [query,'semantic-goal.info'].includes(wire.type) &&
        !['given','depends','condition','concession','exception','polarity','modality'].some(field => wire[field] !== undefined));
}

function readFrame({sop,text,syntax}, fragment = false) {
    if (typeof text !== 'string' || text.length > 220 || typeof syntax !== 'string' || syntax.length > 4096 ||
        !text.trim().endsWith('?') || unsafe.test(text)) return null;
    const {wires} = parseSop(syntax);
    const main = wires.find(wire => wire.type === clauses);
    if (!main || wires.filter(wire => wire.type === clauses).length !== 1) return null;
    const find = id => wires.find(wire => wire.id.$ref === id?.$ref);
    const discourse = lower(main.discourse);
    if (discourse && discourse !== 'and') return null;
    if (main.form === 'fragment') {
        const nod = find(main.complement);
        const word = lower(main.modifier ?? nod?.head);
        const valid = nod ? nod.type === nominal && only(nod,['head']) && wires.length === 2 : wires.length === 1;
        // A complete ellipsis may have a syntax fragment and no independent semantic goal.
        const surface = /^(?:(and)\s+)?(when|where)\s*\?$/iu.exec(text.trim());
        return fragment && valid && (sop === undefined || checkQuery(sop)) &&
            only(main,['form','modifier','complement','discourse']) && lower(surface?.[1]) === discourse &&
            lower(surface?.[2]) === word && ['when','where'].includes(word) ? {wh:word,fragment:true} : null;
    }
    if (!checkQuery(sop) || main.form !== 'interrogative' || !only(main,['form','modifier','subject','verb','auxiliary','complement','discourse'])) return null;
    const subject = find(main.subject), complement = find(main.complement);
    if (!subject || subject.type !== nominal || !only(subject,['head','dependent']) ||
        (main.complement !== undefined && (!complement || complement.type !== nominal || !only(complement,['head','dependent']))) ||
        wires.length !== (complement ? 3 : 2)) return null;
    const subjectText = [...list(subject.dependent),subject.head].join(' ');
    const subjectAsWh = lower(subjectText) === 'who';
    const complementAsWh = complement && !complement.dependent && whWords.has(lower(complement.head));
    const wh = lower(main.modifier) || (subjectAsWh ? 'who' : complementAsWh ? lower(complement.head) : '');
    const aux = lower(main.auxiliary), verb = lower(main.verb);
    const tail = complement && !complementAsWh ? [...list(complement.dependent),complement.head].join(' ') : '';
    if (!whWords.has(wh) || !/^[a-z]{2,32}$/u.test(verb) || (aux && !auxiliaries.has(aux)) ||
        relatives.test(tail) || lex(tail).some(term => pronouns.has(term))) return null;
    const surface = [discourse,wh,aux,subjectAsWh ? '' : subjectText,verb,tail].filter(Boolean).join(' ');
    if (key(surface) !== key(text) || (text.match(/\?/gu)?.length ?? 0) !== 1) return null;
    return {wh,aux,verb,subject:subjectText,subjectAsWh,tail};
}

function sentences(text) {
    return [...text.matchAll(/[^.!?]+[.!?]?/gu)].map(match => {
        const sentence = match[0].trim(), start = match.index + match[0].indexOf(sentence);
        return {text:sentence,start,end:start+sentence.length};
    }).filter(sentence => sentence.text);
}
function subjectPrefix(text, name) {
    return new RegExp('^(?:the )?' + escape(name) + '(?=\\s|$)\\s*','iu').exec(text);
}
function cleanSubjectSentence(text, name, prefix) {
    // Avoid attributing the next pronoun through a sentence with another named entity.
    const other = text.slice(prefix[0].length);
    return !/\p{Lu}[\p{Ll}\p{M}]+(?:\s+\p{Lu}[\p{Ll}\p{M}]+)+/u.test(other) &&
        !key(other).includes(key(name));
}
function subjectPronoun(rows, index, name) {
    if (index < 1) return '';
    const preceding = rows[index-1].text, prefix = subjectPrefix(preceding,name);
    const next = lex(rows[index].text)[0];
    return prefix && pronouns.has(next) && cleanSubjectSentence(preceding,name,prefix) ? next : '';
}
function verbForms(verb, forms = irregular) {
    const lemma = [...forms].find(([,forms]) => forms.includes(verb))?.[0] ?? verb;
    const base = lemma.endsWith('ed') ? lemma.slice(0,-2) : lemma;
    const doubled = /[^aeiou][aeiou][b-df-hj-np-tv-z]$/u.test(lemma) ? lemma + lemma.at(-1) + 'ed' : lemma;
    return new Set([verb,lemma,base,lemma+'s',lemma+'ed',lemma+'d',doubled,base+'e',...(forms.get(lemma) ?? [])]);
}
function eventWindows(rows, name, frame, expectedPronoun = '', forms = irregular) {
    const allowedVerbs = verbForms(frame.verb,forms), tail = lex(frame.tail);
    return rows.filter((row,index) => {
        const agreement = subjectPronoun(rows,index,name);
        const alias = agreement && (!expectedPronoun || agreement === expectedPronoun) ? agreement : null;
        const prefix = subjectPrefix(row.text,name) || (alias && subjectPrefix(row.text,alias));
        if (!prefix) return false;
        const words = lex(row.text.slice(prefix[0].length));
        const verbAt = words.slice(0,4).findIndex(word => allowedVerbs.has(word));
        if (verbAt < 0 || !words.slice(0,verbAt).every(word => auxiliaries.has(word) || word.endsWith('ly'))) return false;
        return !tail.length || (' '+words.slice(verbAt+1).join(' ')+' ').includes(' '+tail.join(' ')+' ');
    });
}

function acceptedReceipt(response,input,passage,chains = [verifiedTools]) {
    const observation = response?.observation, result = response?.result;
    const citation = observation?.value?.citations?.[0];
    const execution = chains.find(chain => result?.calls?.length === chain.length &&
        result.calls.every((call,index)=>call.handler===chain[index]&&call.tool===chain[index]));
    const verifier = execution?.at(-1);
    if (!verifier || response?.status !== 'solved' || observation?.tool !== verifier || observation.status !== 'ok' ||
        observation.epistemic !== 'observed' || observation.complete !== true || observation.usable !== true ||
        stableKey(observation.input) !== stableKey(input) || observation.value.citations?.length !== 1 ||
        citation?.id !== passage.id || citation.text !== passage.text || citation.sourceType !== 'user' ||
        !Number.isSafeInteger(citation.start) || !Number.isSafeInteger(citation.end) ||
        citation.start < 0 || citation.end <= citation.start || citation.end > passage.text.length ||
        passage.text.slice(citation.start,citation.end) !== observation.value.answer ||
        !observation.evidence?.some(item => stableKey(item) === stableKey(citation)) ||
        stableKey(cognitiveResult(result ?? {},verifier)) !== stableKey(observation) ||
        typeof result?.executionId !== 'string' ||
        !result.calls.every(call => stableKey(call.args.input) === stableKey(input) && result.observations?.some(event => event.operation === call.operation &&
                event.tool === call.tool))) return null;
    return {answer:observation.value.answer,start:citation.start,end:citation.end,execution:result.executionId,
        operation:result.calls.at(-1).operation};
}

function expanded(frame, name) {
    const text = [frame.wh,frame.aux,name,frame.verb,frame.tail].filter(Boolean).join(' ')+'?';
    const syntax = serializeCircuit([
        {id:ref('q'),type:clauses,form:'interrogative',modifier:frame.wh,...(frame.aux && {auxiliary:frame.aux}),
            verb:frame.verb,subject:ref('actor'),...(frame.tail && {complement:ref('object')})},
        {id:ref('actor'),type:nominal,head:name},
        ...(frame.tail ? [{id:ref('object'),type:nominal,head:frame.tail}] : []),
    ]).trim();
    const sop = emitSemantic([
        {id:ref('question'),type:query,concept:frame.verb,agent:ref('actor'),[slotFor[frame.wh]]:'asked'},
        {id:ref('actor'),type:query,name:name.split(/\s+/u)},
    ]);
    return {text:text[0].toUpperCase()+text.slice(1),syntax,sop};
}
const clarify = reason => ({status:'needs_input',reason,message:'Please name the person or the event in the selected passage.'});
const abstain = reason => ({status:'abstained',reason});

/** Per-session, opt-in reader wrapper. Grounding and span verification stay in the existing tool chain. */
export function createContextualEvidence({
    readingSource,reader,mode='whole',questionTopics=false,formText='',chains,
} = {}) {
    if (!reader || typeof reader.answer !== 'function' || !readingSource || !['whole','window','witness'].includes(mode)) {
        throw new TypeError('A supplied reading source and passage reader are required');
    }
    const forms = new Map([...irregular].map(([lemma,values])=>[lemma,new Set(values)]));
    for (const row of parseSop(formText).wires) {
        if (row.type !== 'w.lang.en.irregular_form' || !/^[a-z]+$/u.test(row.lemma) || !/^[a-z]+$/u.test(row.form))
            throw new TypeError('Invalid licensed verb morphology');
        if (!forms.has(row.lemma)) forms.set(row.lemma,new Set());
        forms.get(row.lemma).add(row.form);
    }
    const indexedForms=new Map([...forms].map(([lemma,values])=>[lemma,[...values]]));
    let prior, pending;
    const issued = new WeakMap();
    function observe({turn,response,selectionEligible} = {}) {
        prior = pending = undefined;
        if (!validTurn(turn) || selectionEligible !== true) return;
        try {
            const input = response?.observation?.input;
            const passage = selectedReadingSource(readingSource,input?.sourceId);
            const frame = passage && input.originalGoals === undefined && readFrame(input);
            const receipt = frame && acceptedReceipt(response,input,passage,chains);
            if (!receipt) return;
            const name = cleanName(frame.subjectAsWh ? receipt.answer : frame.subject);
            if (!proper.test(name)) return;
            // An object-WH answer and an explicitly named subject may both be people.
            if (frame.wh === 'who' && !frame.subjectAsWh && proper.test(receipt.answer)) return;
            const rows = sentences(passage.text);
            const windows = eventWindows(rows,name,frame,'',indexedForms);
            if (windows.length !== 1 || receipt.start < windows[0].start || receipt.end > windows[0].end) return;
            prior = {turn,passage,name,frame,receipt,rows};
        } catch {
            // Discard malformed or incomplete observations.
        }
    }
    function observeQuestion({turn,sop,text,syntax,sourceId,unread} = {}) {
        // A previous verified receipt is stronger and retains priority.
        if (!questionTopics || prior?.turn === turn || !validTurn(turn) || unread?.length ||
            !Array.isArray(syntax) || syntax.length !== 1) return;
        prior = pending = undefined;
        try {
            const frame = readFrame({sop,text,syntax:syntax[0]});
            const passage = selectedReadingSource(readingSource,sourceId);
            if (!frame || !passage) return;
            const name = cleanName(frame.subjectAsWh ? frame.tail : frame.subject);
            if (!proper.test(name) || !key(text).includes(key(name))) return;
            const rows = sentences(passage.text);
            const assertions = rows.filter(row => {
                const prefix = subjectPrefix(row.text,name);
                return prefix && cleanSubjectSentence(row.text,name,prefix);
            });
            if (!assertions.length) return;
            prior = {turn,passage,name,frame,rows,receipt:null};
        } catch {
            // Rank only a complete previous question with a supported, explicit named topic.
        }
    }
    function ground(sop,{turn,text,syntax,sourceId,unread} = {}) {
        pending = undefined;
        if (!Array.isArray(syntax) || syntax.length !== 1 || !Array.isArray(unread) || unread.length) return {status:'unmatched'};
        try {
            const reading = readFrame({sop,text,syntax:syntax[0]},true);
            if (!reading || (!reading.fragment && (!pronouns.has(lower(reading.subject)) || reading.wh === 'who'))) return {status:'unmatched'};
            if (!prior || !validTurn(turn) || prior.turn !== turn-1 || selectedReadingSource(readingSource,sourceId) !== prior.passage)
                return clarify('missing-current-evidence');
            let frame;
            if (reading.fragment) {
                if (!prior.receipt) return clarify('unverified-prior-event');
                if (!['when','where'].includes(prior.frame.wh) || prior.frame.wh === reading.wh) return clarify('ambiguous-event');
                frame = {...prior.frame,wh:reading.wh};
            } else {
                const names = parseSop(sop).wires.map(wire => list(wire.name).join(' ')).filter(Boolean);
                if (names.some(name=>key(name)!==key(prior.name))) return clarify('conflicting-reference-reading');
                const agreements = new Set(prior.rows.map((_,index) => subjectPronoun(prior.rows,index,prior.name)).filter(Boolean));
                if (agreements.size !== 1 || !agreements.has(lower(reading.subject)))
                    return clarify('missing-pronoun-agreement');
                frame = reading;
            }
            const windows = eventWindows(prior.rows,prior.name,frame,reading.fragment ? '' : lower(reading.subject),indexedForms);
            if (windows.length !== 1) return clarify('ambiguous-or-unsupported-event');
            const window = windows[0], index = prior.rows.indexOf(window);
            if (unsafe.test(window.text)) return clarify('qualified-witness');
            if (!prior.receipt && (reading.fragment || !subjectPronoun(prior.rows,index,prior.name)))
                return clarify('missing-source-reference-link');
            const named = index>0 && subjectPronoun(prior.rows,index,prior.name) ? prior.rows[index-1] : window;
            const input = {...expanded(frame,prior.name),sourceId};
            const plan = groundPassageQuestion(input.sop,{text:input.text,syntax:[input.syntax],sourceId});
            if (plan.status !== 'grounded') return clarify('unusable-resolved-question');
            plan.skill = 'contextual-passage-evidence';
            plan.evidence = {...plan.evidence,resolvedText:input.text,originalText:text,originalSyntax:syntax[0],
                originalSemanticGoal:sop,referent:prior.name,...(prior.receipt ? {previousExecution:prior.receipt.execution,previousOperation:prior.receipt.operation} :
                    {previousQuestion:prior.turn,antecedentWitness:{start:named.start,end:named.end}}),
                window:{start:window.start,end:window.end}};
            pending = {prior,turn,plan,input,window,named};
            issued.set(plan,pending);
            return plan;
        } catch {
            return {status:'unmatched'};
        }
    }
    async function answer(request, options) {
        const active = pending;
        if (!active || request.question !== active.input.text) return reader.answer(request,options);
        const {passage} = active.prior, {window} = active;
        const current = () => pending === active && selectedReadingSource(readingSource,passage.id) === passage;
        if (!current() || request.passages?.length !== 1 || request.passages[0] !== passage) return abstain('source-changed');
        const offset = mode === 'window' ? window.start : mode === 'witness' ? active.named.start : 0;
        const target = mode === 'whole' ? passage : {...passage,text:passage.text.slice(offset,window.end)};
        const result = await reader.answer({question:request.question,passages:[target]},options);
        if (!current()) return abstain('source-changed');
        if (result?.status !== 'answered') return result;
        const evidence = result.evidence;
        if (evidence?.passageId !== passage.id || !Number.isSafeInteger(evidence.start) ||
            !Number.isSafeInteger(evidence.end) || evidence.start < 0 || evidence.end <= evidence.start ||
            evidence.end > target.text.length || target.text.slice(evidence.start,evidence.end) !== result.answer)
            return abstain('invalid-span');
        const start = evidence.start+offset, end = evidence.end+offset;
        if (start < window.start || end > window.end || passage.text.slice(start,end) !== result.answer ||
            key(result.answer) === key(active.prior.name)) return abstain('outside-referent-event');
        return {...result,evidence:{...evidence,start,end,text:result.answer}};
    }
    function validate({turn,plan,response} = {}) {
        const proof = issued.get(plan);
        if (!proof || proof !== pending || proof.turn !== turn ||
            selectedReadingSource(readingSource,proof.prior.passage.id) !== proof.prior.passage) return false;
        try {
            const receipt = acceptedReceipt(response,proof.input,proof.prior.passage,chains);
            return Boolean(receipt && receipt.start >= proof.window.start && receipt.end <= proof.window.end &&
                key(receipt.answer) !== key(proof.prior.name));
        } catch { return false; }
    }
    return {observe,observeQuestion,ground,answer,validate};
}
