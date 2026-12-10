import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {normalizeName} from '../world-catalog/format.mjs';

const catalogTool = 'knowledge.lookup-world-catalog';
export const maxHops = 4;
const part = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} '_-]{0,90}$/u;
const blocked = /\b(?:and|or|if|unless|except|without|instead|currently|latest|not|my|our|your)\b/iu;
export const validPart = value => typeof value === 'string' && part.test(value) && !blocked.test(value);
const canonical = value => normalizeName(value);
const unique = values => [...new Set(values)];

function textPath(text) {
    if (typeof text !== 'string' || text.length > 400) return null;
    const match = /^what is (?:the )?(.+)\?$/iu.exec(text.trim().replace(/\s+/gu, ' '));
    if (!match) return null;
    const parts = match[1].split(/ of (?:the )?/iu).reverse();
    return parts.length >= 3 && parts.length <= maxHops + 1 && parts.every(validPart) ? parts : null;
}

/** Ground only when the complete validated semantic circuit and full question agree. */
export function groundRelationalProof(sop, {text} = {}) {
    const witness = textPath(text);
    if (!witness || typeof sop !== 'string' || sop.length > 8192) return {status: 'unmatched'};
    const check = checkSemanticGoal(sop);
    if (!check.ok || check.wires.length !== witness.length - 1) return {status: 'unmatched'};
    const wires = new Map(check.wires.map(wire => [wire.id, wire]));
    let cursor = wires.get(check.root);
    for (let position = witness.length - 1; position > 0; position--) {
        if (cursor?.type !== 'semantic-goal.query' || cursor.slots.length !== 2 ||
            !validPart(cursor.attrs.concept) || canonical(cursor.attrs.concept) !== canonical(witness[position]))
            return {status: 'unmatched'};
        const possessor = cursor.attrs.possessor;
        if (position === 1 && (!validPart(possessor) || canonical(possessor) !== canonical(witness[0])))
            return {status: 'unmatched'};
        cursor = wires.get(possessor?.$ref);
    }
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
            if (!data?.entity?.id || !data.schemaSlot || !Array.isArray(data.values) || !data.values.length ||
                !data.values.every(row => row.id && /^https:\/\//u.test(row.url)) ||
                request.input.type && data.entity.type !== request.input.type)
                return stop('uncited-or-mismatched-observation', request.input);
            if (!charge(data.bytes)) return stop('budget', request.input);
            const key = JSON.stringify([data.entity.id, data.attribute]);
            if (seen.has(key)) return stop('cyclic', request.input);
            seen.add(key);
            const values = unique(data.values.map(row => row.value));
            const support = [...data.entity.lexicalEvidence ?? [], ...data.values];
            citations.push(...support);
            Object.assign(step, {schemaSlot: data.schemaSlot, values, citations: support, bytes: data.bytes});
            if (steps.length === path.length)
                return finish({status: 'proved', values});
            const targets = unique(data.targetTypes ?? []);
            if (values.length !== 1) return stop('multiple-intermediate-values', request.input);
            if (!validPart(values[0]) || !targets.length ||
                !targets.every(type => /^k\.[\w.-]+\.[\w.-]+$/u.test(type)))
                return stop('untyped-intermediate-value', request.input);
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
                if (!found.complete || found.candidates.length !== 1 || !targets.includes(found.candidates[0].type))
                    return stop(found.status === 'budget' ? 'budget' : 'unresolved-target-type', request.input);
                type = found.candidates[0].type;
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
