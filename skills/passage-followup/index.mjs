import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop, serializeCircuit} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {cognitiveResult} from '../../tools/default/catalog.mjs';
import {searchTool, extractTool} from '../evidence-qa/index.mjs';
import {groundPassageQuestion, verifyTool} from '../evidence-qa/ground.mjs';
import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';

const nominal = 'syntax.nominal', clause = 'syntax.clause', query = 'semantic-goal.query';
const roles = new Map([['founded', 'found'], ['established', 'establish'], ['created', 'create']]);
const organization = /^(?:association|center|centre|club|college|company|foundation|institute|laboratory|library|museum|network|observatory|organization|school|society|theatre|theater|university|workshop)$/iu;
const fullName = /^\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+){1,3}$/u;
const question = /^(?:(and)\s+)?(when|where)\s+(?:(was)\s+(he|she)\s+(born)|(did)\s+(he|she)\s+(die))\s*\?$/iu;
const only = (node, keys) => Object.keys(node ?? {}).every(key => ['id', 'type', ...keys].includes(key));
const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const words = text => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ') ?? '';
const turnId = turn => Number.isSafeInteger(turn) && turn > 0;
const expectedTools = [searchTool, extractTool, verifyTool];

function exactReceipt(response, input, passage) {
    const observation = response?.observation;
    const run = response?.result;
    const citation = observation?.value?.citations?.[0];
    if (response?.status !== 'solved' || observation?.tool !== verifyTool || observation.status !== 'ok' ||
        observation.complete !== true || observation.usable !== true || observation.epistemic !== 'observed' ||
        !Array.isArray(observation.value.citations) || observation.value.citations.length !== 1 ||
        observation.input?.sourceId !== passage.id || stableKey(observation.input) !== stableKey(input) ||
        !Number.isSafeInteger(citation?.start) || !Number.isSafeInteger(citation?.end) ||
        citation.start < 0 || citation.end <= citation.start || citation.end > passage.text.length ||
        citation.id !== passage.id || citation.sourceType !== 'user' || citation.text !== passage.text ||
        passage.text.slice(citation.start, citation.end) !== observation.value.answer ||
        !Array.isArray(observation.evidence) || !observation.evidence.some(item => stableKey(item) === stableKey(citation)) ||
        stableKey(cognitiveResult(run ?? {}, verifyTool)) !== stableKey(observation) ||
        typeof run?.executionId !== 'string' || run.executionId.length > 160 ||
        typeof run.traceText !== 'string' || run.traceText.length > 32768 ||
        !Array.isArray(run.calls) || run.calls.length !== expectedTools.length ||
        !run.calls.every((call, i) => call.tool === expectedTools[i] && call.handler === expectedTools[i] &&
            stableKey(call.args.input) === stableKey(input)))
        return null;
    const accepted = new Set(parseSop(run.traceText).wires
        .filter(w => w.type === 'agent.event' && w.kind === 'observed' && w.outcome === 'ok')
        .map(w => w.operation));
    if (!run.calls.every(call => accepted.has(call.operation) &&
        run.observations?.some(event => event.tool === call.tool && event.operation === call.operation))) return null;
    return {answer: observation.value.answer, start: citation.start, end: citation.end, execution: run.executionId,
        operation: run.calls.at(-1).operation};
}

function foundingQuestion(input) {
    if (typeof input?.text !== 'string' || input.text.length > 220 || typeof input.syntax !== 'string' ||
        input.syntax.length > 4096 || !checkSemanticGoal(input.sop).ok) return null;
    const {wires} = parseSop(input.syntax);
    const verb = wires.find(node => node.type === clause);
    const find = ref => wires.find(node => node.id.$ref === ref?.$ref);
    const who = find(verb?.subject), object = find(verb?.complement);
    const role = roles.get(lower(verb?.verb));
    if (wires.length !== 3 || !soleQuestion(verb) || !role ||
        !only(verb, ['form', 'verb', 'subject', 'complement']) ||
        who?.type !== nominal || lower(who.head) !== 'who' || !only(who, ['head']) ||
        object?.type !== nominal || !only(object, ['head','dependent']) || !organization.test(object.head)) return null;
    const target = [...list(object.dependent), object.head].join(' ').replace(/^(?:the|a|an)\s+/iu, '');
    const {wires: goals} = parseSop(input.sop);
    const [root, named] = goals;
    if (goals.length !== 2 || root.type !== query || root.concept !== role || root.agent !== 'asked' ||
        !only(root, ['concept','agent','tense','theme']) || root.theme?.$ref !== named.id.$ref ||
        named.type !== query || !only(named, ['name']) ||
        words(list(named.name).join(' ')) !== words(target) ||
        words(input.text) !== words('Who ' + verb.verb + ' ' + [...list(object.dependent), object.head].join(' ')) ||
        !input.text.trim().endsWith('?')) return null;
    return {target, verb: verb.verb};
}
const soleQuestion = verb => verb?.type === clause && verb.form === 'interrogative';

function foundedSpan(passage, receipt, {target,verb}) {
    if (typeof receipt.answer !== 'string' || receipt.answer.length > 96 || !fullName.test(receipt.answer)) return false;
    const leading = '(?:^|[.!?]\\s+)(?:In \\d{4},\\s+)?';
    const trailing = '(?:\\s+in \\d{4})?(?=[.!?]|$)';
    const active = escape(receipt.answer) + '\\s+' + escape(verb) + '\\s+(?:the\\s+)?' + escape(target);
    const passive = '(?:the\\s+)?' + escape(target) + '\\s+was\\s+' + escape(verb) + '\\s+by\\s+' + escape(receipt.answer);
    const matches = [...passage.text.matchAll(new RegExp(leading + '(?:' + active + '|' + passive + ')' + trailing, 'giu'))];
    return matches.length === 1 && receipt.start >= matches[0].index && receipt.end <= matches[0].index + matches[0][0].length;
}

function continuation(sop, {text,syntax,unread} = {}) {
    if (typeof text !== 'string' || text.length > 120 || !Array.isArray(syntax) || syntax.length !== 1 ||
        typeof syntax[0] !== 'string' || syntax[0].length > 2048 ||
        !Array.isArray(unread) || unread.length || typeof sop !== 'string' || sop.length > 2048 ||
        !checkSemanticGoal(sop).ok) return null;
    const match = question.exec(text.trim());
    if (!match) return null;
    const [, conjunction, wh, auxiliary, birthPronoun, born, did, deathPronoun, die] = match.map(lower);
    const subject = birthPronoun || deathPronoun, verb = born || die;
    const syntaxWires = parseSop(syntax[0]).wires;
    const main = syntaxWires.find(n => n.type === clause);
    const person = syntaxWires.find(n => n.id.$ref === main?.subject?.$ref);
    if (syntaxWires.length !== 2 || !soleQuestion(main) || lower(main.auxiliary) !== (auxiliary || did) ||
        lower(main.verb) !== verb || lower(main.modifier) !== wh || lower(main.discourse) !== conjunction ||
        !only(main, ['form','auxiliary','verb','modifier','discourse','subject']) ||
        person?.type !== nominal || lower(person.head) !== subject || !only(person, ['head'])) return null;
    const {wires} = parseSop(sop);
    const [root, referent] = wires;
    const role = born ? 'theme' : 'agent', slot = wh === 'when' ? 'time' : 'location';
    if (wires.length !== 2 || root.type !== query || root.concept !== (born ? 'bear' : 'die') ||
        root[role]?.$ref !== referent.id.$ref || root[slot] !== 'asked' ||
        !only(root, ['concept','tense',role,slot]) || referent.type !== query ||
        !only(referent, ['quantity','animacy','gender','inferred','name'])) return null;
    const unresolved = referent.quantity === 1 && referent.animacy === 'human' &&
        referent.gender === (subject === 'she' ? 'female' : 'male') &&
        only(referent, ['quantity','animacy','gender','inferred']);
    const copiedName = referent.name && only(referent,['name','inferred'])
        ? words(list(referent.name).join(' ')) : '';
    if (!unresolved && !copiedName) return null;
    return {wires, syntaxWires, person, referent, copiedName, wh, auxiliary: auxiliary || did, verb};
}

const date = /^(?:\d{4}|(?:\d{1,2}\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+\d{1,2},?)?\s+\d{4})$/u;
const place = /^\p{Lu}[\p{L}'’-]*(?:\s+(?:\p{Lu}[\p{L}'’-]*|of|the|and)){0,5}$/u;
function biographicalSpan(passage, name, followup) {
    const action = followup.verb === 'born' ? 'was born' : 'died';
    const event = followup.verb === 'born' ? /\b(?:born|birth)\b/giu : /\b(?:die[ds]?|death|passed away)\b/giu;
    const mention = new RegExp('(?:^|[^\\p{L}])' + escape(name) + '(?=$|[^\\p{L}])', 'iu');
    // A second mention of the event is competing evidence even when it is
    // reported inside another clause. Do not choose between reports.
    const mentions = passage.text.split(/[.!?]+/u).filter(part => mention.test(part))
        .flatMap(part => part.match(event) ?? []);
    if (mentions.length !== 1)
        return null;
    const sentences = new RegExp('(?:^|[.!?]\\s+)(' + escape(name) + '\\s+' + action + '\\s+[^.!?]+)(?=[.!?]|$)', 'gu');
    const matches = [...passage.text.matchAll(sentences)];
    if (matches.length !== 1) return null;
    const sentence = matches[0][1];
    const origin = matches[0].index + matches[0][0].length - sentence.length;
    const candidates = [...sentence.matchAll(/\b(?:in|at|on)\s+(.+?)(?=\s+(?:in|at|on)\s+|$)/gu)]
        .map(match => {
            const value = match[1].trim().replace(/,$/u, '');
            const start = origin + match.index + match[0].indexOf(match[1]);
            return {start,end:start+value.length,value};
        })
        .filter(span => followup.wh === 'when' ? date.test(span.value) : place.test(span.value) && !date.test(span.value));
    return candidates.length === 1 ? candidates[0] : null;
}

const clarify = () => ({status:'needs_input', reason:'unresolved-supplied-passage-person',
    message:'Which person in the supplied passage do you mean? Please use their name.'});

export function createPassageFollowup({readingSource}) {
    const issued = new WeakMap();
    let prior;
    function observe({turn, plan, response, selectionEligible} = {}) {
        prior = undefined;
        if (!turnId(turn) || selectionEligible !== true || plan?.tool !== verifyTool ||
            plan.skill !== 'supplied-passage-question') return;
        try {
            const input = response?.observation?.input;
            if (input?.originalGoals !== undefined) return;
            const passage = selectedReadingSource(readingSource, input?.sourceId);
            const frame = passage && foundingQuestion(input);
            const receipt = frame && exactReceipt(response, input, passage);
            if (receipt && foundedSpan(passage, receipt, frame))
                prior = Object.freeze({turn, passage, target: words(frame.target), receipt:Object.freeze(receipt)});
        } catch {
            // An unusable observation cannot become a dialogue antecedent.
        }
    }

    function ground(sop, {turn, sourceId, ...reading} = {}) {
        try {
            const form = continuation(sop, reading);
            if (!form) return {status:'unmatched'};
            if (!turnId(turn) || prior?.turn !== turn - 1 ||
                selectedReadingSource(readingSource, sourceId) !== prior?.passage) return clarify();
            const name = prior.receipt.answer;
            // The language reader can copy the named organization from the last
            // question into the human subject slot. The literal prior answer is
            // the only other anchor this narrow selection permits.
            if (form.copiedName && ![prior.target, words(name)].includes(form.copiedName)) return clarify();
            const witness = biographicalSpan(prior.passage, name, form);
            if (!witness) return clarify();
            const syntax = serializeCircuit(form.syntaxWires.map(node => node === form.person
                ? {...node,head:name} : node));
            const revised = emitSemantic(form.wires.map(node => node === form.referent
                ? {id:node.id,type:query,name:name.split(/\s+/u)} : node), {sourceText:sop});
            const text = (form.wh === 'when' ? 'When' : 'Where') + ' ' + form.auxiliary + ' ' + name + ' ' + form.verb + '?';
            const plan = groundPassageQuestion(revised, {text,syntax:[syntax],sourceId});
            if (plan.status !== 'grounded') return clarify();
            plan.skill = 'supplied-passage-followup';
            plan.evidence = {...plan.evidence, originalText:reading.text, originalSemanticGoal:sop, originalSyntax:reading.syntax[0],
                resolvedText:text, referent:name, previousExecution:prior.receipt.execution,
                previousOperation:prior.receipt.operation, sourceId, priorSpan:{start:prior.receipt.start,end:prior.receipt.end}};
            issued.set(plan,{turn,prior,witness,input:{text,syntax,sop:revised,sourceId}});
            return plan;
        } catch {
            return {status:'unmatched'};
        }
    }

    function validate({turn,plan,response} = {}) {
        const proof = issued.get(plan);
        if (!proof || prior !== proof.prior || proof.turn !== turn ||
            selectedReadingSource(readingSource, proof.prior.passage.id) !== proof.prior.passage) return false;
        try {
            const actual = exactReceipt(response, proof.input, proof.prior.passage);
            return Boolean(actual && actual.start === proof.witness.start && actual.end === proof.witness.end);
        } catch {
            return false;
        }
    }
    return {ground,observe,validate};
}
