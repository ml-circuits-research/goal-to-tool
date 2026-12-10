import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {normalizeName} from '../world-catalog/format.mjs';
import {readRelationalSyntax} from './syntax-path.mjs';

const catalogTool = 'knowledge.lookup-world-catalog';
export const maxHops = 4;
const part = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} '_-]{0,90}$/u;
const blocked = /\b(?:and|or|if|unless|except|without|instead|currently|latest|not|my|our|your)\b/iu;
export const validPart = value => typeof value === 'string' && part.test(value) && !blocked.test(value);
const canonical = value => normalizeName(value);
const unique = values => [...new Set(values)];

export function inspectRelationalFact(data, expectedType) {
    if (!data?.entity?.id || !data.schemaSlot || typeof data.attribute !== 'string' ||
        !Array.isArray(data.values) || !data.values.length ||
        !data.values.every(row => row?.id && typeof row.url === 'string' && /^https:\/\//u.test(row.url)) ||
        expectedType && data.entity.type !== expectedType) return null;
    return {key: JSON.stringify([data.entity.id, data.attribute]),
        values: unique(data.values.map(row => row.value)),
        citations: [...data.entity.lexicalEvidence ?? [], ...data.values]};
}

export function relationalTarget(data, values) {
    const targets = unique(data.targetTypes ?? []);
    if (values.length !== 1) return {reason:'multiple-intermediate-values'};
    if (!validPart(values[0]) || !targets.length ||
        !targets.every(type => /^k\.[\w.-]+\.[\w.-]+$/u.test(type)))
        return {reason:'untyped-intermediate-value'};
    return {entity:values[0], targets};
}

export function resolvedRelationalType(found, targets) {
    return found?.complete && found.candidates?.length === 1 && targets.includes(found.candidates[0].type) ?
        found.candidates[0].type : undefined;
}

function textPath(text) {
    if (typeof text !== 'string' || text.length > 400) return null;
    const match = /^what is (?:the )?(.+)\?$/iu.exec(text.trim().replace(/\s+/gu, ' '));
    if (!match) return null;
    const parts = match[1].split(/ of (?:the )?/iu).reverse();
    return parts.length >= 3 && parts.length <= maxHops + 1 && parts.every(validPart) ? parts : null;
}

// A query nominal can carry its modifiers as separate property slots. Preserve
// their surface order and consume every slot before using a catalog key.
function nominalLabel(wire, ownerRequired) {
    if (wire?.type !== 'semantic-goal.query') return undefined;
    const slots = wire.slots;
    if (!ownerRequired && slots.length && slots.every(slot => slot.key === 'name' && slot.kind === 'string')) {
        return slots.map(slot => slot.value).join(' ');
    }
    if (slots.some(slot => !(slot.key === 'concept' || slot.key === 'property' ||
        (ownerRequired && slot.key === 'possessor')))) return undefined;
    if (ownerRequired !== Object.hasOwn(wire.attrs,'possessor') || !validPart(wire.attrs.concept)) return undefined;
    const modifiers = slots.filter(slot => slot.key === 'property');
    if (!modifiers.every(slot => slot.kind === 'string' && validPart(slot.value))) return undefined;
    return [...modifiers.map(slot => slot.value),wire.attrs.concept].join(' ');
}

/** Ground only when the complete validated semantic circuit and full question agree. */
export function groundRelationalProof(sop, {text,syntax} = {}) {
    const syntaxPath=readRelationalSyntax(text,syntax,validPart,maxHops);
    // Legacy meaning-only callers can still submit the fully checked canonical
    // wording. A supplied analysis must independently account for the question.
    const witness=syntaxPath?.witness ?? (!syntax ? textPath(text) : null);
    if (!witness || typeof sop !== 'string' || sop.length > 8192) return {status: 'unmatched'};
    const check = checkSemanticGoal(sop);
    if (!check.ok) return {status: 'unmatched'};
    const wires = new Map(check.wires.map(wire => [wire.id, wire]));
    let cursor = wires.get(check.root);
    if (syntaxPath) {
        const {arguments:participants,verb,auxiliary,form,punctuation}=syntaxPath;
        if (cursor?.attrs.concept==='tell') {
            const subject=participants.find(role=>role.role==='subject');
            const recipient=participants.find(role=>role.role==='complement');
            const interrogative=form==='interrogative' && punctuation==='?' && subject?.word==='you' &&
                ['can','could','would','will'].includes(auxiliary) && participants.length===2;
            const imperative=form==='imperative' && punctuation!=='?' && !auxiliary && !subject && participants.length===1;
            if (cursor.type!=='semantic-goal.query' || cursor.attrs.agent!=='assistant' || cursor.attrs.recipient!=='user' ||
                cursor.slots.length!==4 || !cursor.attrs.theme?.$ref || verb!==cursor.attrs.concept || recipient?.word!=='me' ||
                !(interrogative||imperative)) return {status:'unmatched'};
            wires.delete(cursor.id);
            cursor=wires.get(cursor.attrs.theme.$ref);
        } else {
            const question=participants[0];
            if (form!=='interrogative' || punctuation!=='?' || auxiliary || !['is','are'].includes(verb) ||
                participants.length!==1 || question.word!=='what') return {status:'unmatched'};
            if (cursor?.attrs.concept==='be') {
                const themes=cursor.slots.filter(slot=>slot.key==='theme');
                const owner=themes.find(slot=>slot.kind==='ref');
                if (cursor.type!=='semantic-goal.query' || cursor.attrs.tense!=='present' || cursor.slots.length!==4 ||
                    themes.length!==2 || !owner || !themes.some(slot=>slot.kind==='atom'&&slot.value==='asked'))
                    return {status:'unmatched'};
                wires.delete(cursor.id);
                cursor=wires.get(owner.value.$ref);
            }
        }
    }
    for (let position = witness.length - 1; position > 0; position--) {
        if (canonical(nominalLabel(cursor,true)) !== canonical(witness[position])) return {status:'unmatched'};
        wires.delete(cursor.id);
        const owner = cursor.attrs.possessor;
        cursor = wires.get(owner?.$ref);
        if (position === 1) {
            const entity = cursor ? nominalLabel(cursor,false) : owner;
            if (canonical(entity) !== canonical(witness[0])) return {status:'unmatched'};
            if (cursor) wires.delete(cursor.id);
        }
    }
    if (wires.size) return {status:'unmatched'};
    const [entity, ...attributes] = witness;
    return {status: 'grounded', tool: catalogTool, skill: 'relational-proof', input: {entity, attributes},
        evidence: {originalSemanticGoal: sop}};
}

const sameInput = (given, expected) => given && Object.keys(given).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) => given[key] === value);

/** Session-owned state. The caller executes each request via its registered read tool. */
export function createRelationalCursor(plan, {
    resolveTargets, clock = () => performance.now(), maxMs = 1500, maxBytes = 96_000,
    maxReads = 7, setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) {
    const {entity, attributes} = plan?.input ?? {};
    const bounded = (value, max) => Number.isSafeInteger(value) && value > 0 && value <= max;
    if (plan?.skill !== 'relational-proof' || !validPart(entity) || !Array.isArray(attributes) ||
        attributes.length < 2 || attributes.length > maxHops || !attributes.every(validPart) ||
        !bounded(maxMs, 10_000) || !bounded(maxBytes, 400_000) || !bounded(maxReads, 7))
        throw new TypeError('Invalid relational proof plan or budget');
    const path = [...attributes];
    const end = clock() + maxMs;
    const controller = new AbortController();
    const deadlineError = () => new DOMException('Relational proof deadline expired', 'TimeoutError');
    const timer = setTimer(() => controller.abort(deadlineError()), maxMs);
    const seen = new Set();
    const steps = [], citations = [];
    let next = {entity, attribute: path[0]};
    let pending, terminal, reads = 0, bytes = 0;
    const budget = () => ({reads, bytes, maxReads, maxBytes, maxMs});
    function expired() {
        if (clock() >= end && !controller.signal.aborted) controller.abort(deadlineError());
        return controller.signal.aborted;
    }
    function finish(fields) {
        clearTimer(timer);
        next = undefined;
        pending = undefined;
        return terminal = {...fields, steps: [...steps], citations: [...citations], budget: budget()};
    }
    const stop = (reason, input) => finish({status: 'unresolved', reason, input});
    function charge(used) {
        if (!Number.isSafeInteger(used) || used < 0 || used > maxBytes - bytes) return false;
        bytes += used;
        return true;
    }
    return Object.freeze({
        signal: controller.signal,
        next() {
            if (pending || terminal || !next) return undefined;
            if (expired() || bytes >= maxBytes || reads >= maxReads) {
                stop('budget', next);
                return undefined;
            }
            reads++;
            const input = Object.freeze({...next, maxBytes: maxBytes - bytes});
            const requestText = cognitiveRequest(catalogTool, input);
            pending = Object.freeze({skill: plan.skill, tool: catalogTool, input, requestText,
                evidence: {hop: steps.length + 1, ...(!steps.length ? plan.evidence :
                    {boundFrom: steps.at(-1).request, targetType: input.type})}});
            return pending;
        },
        async observe(response) {
            if (!pending || terminal) throw Error('No relational request is awaiting an observation');
            const request = pending;
            pending = undefined;
            next = undefined;
            const calls = response?.result?.calls ?? [];
            const step = {request: request.requestText, input: request.input, calls, status: response?.status};
            steps.push(step);
            if (expired()) return stop('budget', request.input);
            const observation = response?.observation;
            if (calls.length !== 1 || calls[0].handler !== catalogTool ||
                !sameInput(calls[0].args?.input, request.input)) return stop('unverified-tool-call', request.input);
            if (response.status !== 'solved' || observation?.tool !== catalogTool ||
                observation.status !== 'ok' || !observation.complete || !sameInput(observation.input, request.input)) {
                const rejected = response.result?.facts?.find(fact => fact.concept === 'cognition-result' &&
                    fact.tool === catalogTool && sameInput(fact.input?.$data, request.input));
                const payload = rejected?.value?.$data;
                if (payload?.bytes !== undefined && !charge(payload.bytes)) return stop('budget', request.input);
                if (payload?.status) step.catalogStatus = payload.status;
                return stop(payload?.status === 'budget' ? 'budget' : 'unresolved-observation', request.input);
            }
            const data = observation.value;
            const fact = inspectRelationalFact(data, request.input.type);
            if (!fact) return stop('uncited-or-mismatched-observation', request.input);
            if (!charge(data.bytes)) return stop('budget', request.input);
            const {key, values, citations: support} = fact;
            if (seen.has(key)) return stop('cyclic', request.input);
            seen.add(key);
            citations.push(...support);
            Object.assign(step, {schemaSlot: data.schemaSlot, values, citations: support, bytes: data.bytes});
            if (steps.length === path.length)
                return finish({status: 'proved', values});
            const {targets, reason} = relationalTarget(data, values);
            if (reason) return stop(reason, request.input);
            let type = targets[0];
            if (targets.length > 1) {
                if (!resolveTargets) return stop('unresolved-target-type', request.input);
                if (bytes >= maxBytes || reads >= maxReads) return stop('budget', request.input);
                reads++;
                let found;
                try {
                    found = await resolveTargets(values[0], targets, {signal: controller.signal, maxBytes: maxBytes - bytes});
                } catch (error) {
                    if (expired()) return stop('budget', request.input);
                    throw error;
                }
                if (expired() || !charge(found?.bytes)) return stop('budget', request.input);
                type = resolvedRelationalType(found, targets);
                if (!type) return stop(found.status === 'budget' ? 'budget' : 'unresolved-target-type', request.input);
                step.resolution = {type, bytes: found.bytes};
            }
            next = {entity: values[0], type, attribute: path[steps.length]};
            return undefined;
        },
        outcome() { return terminal; },
        dispose() {
            clearTimer(timer);
            if (!terminal) controller.abort();
        },
    });
}
