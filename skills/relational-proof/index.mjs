import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {catalogClarification} from '../world-catalog/clarification.mjs';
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

const candidateKey = candidate => stableKey([candidate.id, candidate.attribute]);
const witness = ({entity, attribute, schemaSlot, targetTypes, values}) =>
    stableKey({entity, attribute, schemaSlot, targetTypes, values});

function completeChoices(data, input) {
    const candidates = data?.candidates;
    if (data?.status !== 'ambiguous' || data.complete !== true || !Array.isArray(candidates) ||
        candidates.length < 2 || candidates.length > 16 || data.found !== candidates.length ||
        !candidates.every(row => typeof row.id === 'string' && row.id.length <= 256 &&
            typeof row.type === 'string' && row.type === input.type &&
            typeof row.world === 'string' && row.type.startsWith(row.world + '.') &&
            typeof row.attribute === 'string' && row.identity &&
            typeof row.identity === 'object' && !Array.isArray(row.identity))) return null;
    return candidates;
}

function compatible(candidate, predecessor) {
    if (candidate.world !== predecessor.world) return true;
    const typeName = predecessor.type?.split('.').at(-1);
    const scope = Object.entries(candidate.identity).find(([field]) => canonical(field) === canonical(typeName ?? ''));
    if (!scope) return true;
    return typeof scope[1] === 'string' && canonical(scope[1]) === canonical(predecessor.name);
}

/** Session-owned state. The caller executes each request via its registered read tool. */
export function createRelationalCursor(plan, {
    resolveTargets, clock = () => performance.now(), maxMs = 1500, maxBytes = 96_000,
    maxReads = 7, maxPauseMs = 90_000, setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) {
    const {entity, attributes} = plan?.input ?? {};
    const bounded = (value, max) => Number.isSafeInteger(value) && value > 0 && value <= max;
    if (plan?.skill !== 'relational-proof' || !validPart(entity) || !Array.isArray(attributes) ||
        attributes.length < 2 || attributes.length > maxHops || !attributes.every(validPart) ||
        !bounded(maxMs, 10_000) || !bounded(maxBytes, 400_000) || !bounded(maxReads, 7) ||
        !bounded(maxPauseMs, 300_000)) throw new TypeError('Invalid relational proof plan or budget');

    const path = [...attributes], originalEvidence = structuredClone(plan.evidence);
    const steps = [], operations = new Set();
    let next = {entity, attribute: path[0]};
    let pending, terminal, controller, timer, started, paused, replay;
    let reads = 0, bytes = 0, activeMs = 0;
    let linked = [], citations = [], seen = new Set();
    const deadlineError = () => new DOMException('Relational proof deadline expired', 'TimeoutError');
    function begin() {
        started = clock();
        controller = new AbortController();
        const current = controller;
        timer = setTimer(() => current.abort(deadlineError()), Math.max(0, maxMs - activeMs));
    }
    begin();

    const elapsed = () => activeMs + (started === undefined ? 0 : Math.max(0, clock() - started));
    const budget = () => ({reads, bytes, maxReads, maxBytes, maxMs, activeMs: elapsed()});
    function expired() {
        if (elapsed() >= maxMs && !controller.signal.aborted) controller.abort(deadlineError());
        return controller.signal.aborted;
    }
    function endSegment() {
        activeMs = elapsed();
        started = undefined;
        clearTimer(timer);
    }
    function view(fields) {
        return structuredClone({...fields, steps, citations, budget: budget()});
    }
    function finish(fields) {
        endSegment();
        next = pending = paused = undefined;
        return terminal = view(fields);
    }
    const stop = (reason, input) => finish({status: 'unresolved', reason, input});
    function charge(used) {
        if (!Number.isSafeInteger(used) || used < 0 || used > maxBytes - bytes) return false;
        bytes += used;
        return true;
    }
    function ambiguity(data, input) {
        if (!linked.length || input.record) return stop('unresolved-observation', input);
        const candidates = Number.isSafeInteger(data.bytes) ? completeChoices(data, input) : null;
        if (!candidates) return stop(replay ? 'changed-ambiguity' : 'incomplete-ambiguity', input);
        const fingerprint = stableKey(candidates.map(row => stableKey(row)).sort());
        if (replay) {
            if (replay.linked.length !== linked.length || replay.fingerprint !== fingerprint)
                return stop('changed-ambiguity', input);
            const selected = candidates.find(candidate => candidateKey(candidate) === replay.selected);
            if (!selected || !compatible(selected, linked.at(-1).entity))
                return stop('incompatible-record-scope', input);
            replay.selection = selected;
            const {maxBytes: ignored, ...selector} = input;
            next = {...selector, world: selected.world, record: selected.id, slot: selected.attribute};
            return undefined;
        }
        if (reads + path.length + 1 > maxReads)
            return stop('budget', input);
        const {maxBytes: ignored, ...selector} = input;
        const choices = catalogClarification(candidates, selector, originalEvidence);
        if (!choices) return stop('indistinguishable-records', input);
        endSegment();
        paused = {candidates: structuredClone(candidates), fingerprint, choices,
            expires: clock() + maxPauseMs, input};
        return view({status: 'paused', input, choices, expires: paused.expires});
    }
    return Object.freeze({
        get signal() { return controller.signal; },
        next() {
            if (pending || terminal || paused || !next) return undefined;
            if (expired() || bytes >= maxBytes || reads >= maxReads) {
                stop('budget', next);
                return undefined;
            }
            reads++;
            const input = Object.freeze({...next, maxBytes: maxBytes - bytes});
            const requestText = cognitiveRequest(catalogTool, input);
            pending = Object.freeze({skill: plan.skill, tool: catalogTool, input, requestText,
                evidence: {hop: linked.length + 1, ...(replay && {phase: input.record ? 'selected' : 'revalidate'}),
                    ...(!linked.length ? originalEvidence : {boundFrom: linked.at(-1).request, targetType: input.type})}});
            return pending;
        },
        resume({selectedRecord, attribute} = {}) {
            if (!paused || pending || terminal) return false;
            if (clock() >= paused.expires) {
                stop('expired-record-selection', paused.input);
                return false;
            }
            const key = candidateKey({id: selectedRecord, attribute});
            if (!paused.candidates.some(candidate => candidateKey(candidate) === key)) return false;
            replay = {selected: key, fingerprint: paused.fingerprint, linked: linked.map(row => row.witness)};
            linked = [];
            citations = [];
            seen = new Set();
            paused = undefined;
            next = {entity, attribute: path[0]};
            begin();
            return true;
        },
        cancel() {
            if (terminal) return;
            if (!paused) controller.abort();
            finish({status: 'cancelled'});
        },
        async observe(response) {
            if (!pending || terminal) throw Error('No relational request is awaiting an observation');
            const request = pending;
            pending = undefined;
            next = undefined;
            const calls = response?.result?.calls ?? [];
            const step = {request: request.requestText, input: request.input, calls, status: response?.status,
                ...(request.evidence.phase && {phase: request.evidence.phase})};
            steps.push(step);
            if (expired()) return stop('budget', request.input);
            const operation = calls[0]?.operation;
            const observation = response?.observation;
            if (calls.length !== 1 || calls[0].handler !== catalogTool ||
                typeof operation !== 'string' || !operation || operations.has(operation) ||
                !sameInput(calls[0].args?.input, request.input)) return stop('unverified-tool-call', request.input);
            operations.add(operation);
            if (response.status !== 'solved' || observation?.tool !== catalogTool ||
                observation.status !== 'ok' || !observation.complete || !sameInput(observation.input, request.input)) {
                const rejected = response.result?.facts?.find(fact => fact.concept === 'cognition-result' &&
                    fact.tool === catalogTool && sameInput(fact.input?.$data, request.input));
                const payload = rejected?.value?.$data;
                if (payload?.bytes !== undefined && !charge(payload.bytes)) return stop('budget', request.input);
                if (payload?.status) step.catalogStatus = payload.status;
                if (response.status === 'tool_stopped' && rejected?.status === 'not-found' && payload?.status === 'ambiguous')
                    return ambiguity(payload, request.input);
                return stop(payload?.status === 'budget' ? 'budget' : payload?.status === 'conflict'
                    ? 'conflicting-record-data' : 'unresolved-observation', request.input);
            }
            const data = observation.value;
            if (!data?.entity?.id || !data.schemaSlot || !Array.isArray(data.values) || !data.values.length ||
                !data.values.every(row => row.id && /^https:\/\//u.test(row.url)) ||
                request.input.type && data.entity.type !== request.input.type ||
                request.input.record && (data.entity.id !== request.input.record ||
                    data.entity.world !== request.input.world || data.attribute !== request.input.slot ||
                    stableKey(data.entity.identity) !== stableKey(replay?.selection?.identity)))
                return stop('uncited-or-mismatched-observation', request.input);
            if (!charge(data.bytes)) return stop('budget', request.input);
            if (request.input.record) {
                const revisions = new Set(citations.map(row => row.sourceRevision).filter(Boolean));
                if (revisions.size !== 1 || !data.values.every(row => revisions.has(row.sourceRevision)))
                    return stop('changed-catalog-revision', request.input);
            }
            const fingerprint = witness(data);
            if (replay?.linked[linked.length] !== undefined && replay.linked[linked.length] !== fingerprint)
                return stop('changed-intermediate-evidence', request.input);
            if (replay && linked.length === replay.linked.length && !request.input.record)
                return stop('changed-ambiguity', request.input);
            const key = JSON.stringify([data.entity.id, data.attribute]);
            if (seen.has(key)) return stop('cyclic', request.input);
            seen.add(key);
            const values = unique(data.values.map(row => row.value));
            const support = [...data.entity.lexicalEvidence ?? [], ...data.values];
            citations.push(...support);
            Object.assign(step, {schemaSlot: data.schemaSlot, values, citations: support, bytes: data.bytes});
            linked.push({entity: structuredClone(data.entity), request: step.request, witness: fingerprint});
            if (request.input.record) replay = undefined;
            if (linked.length === path.length) return finish({status: 'proved', values});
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
                    if (terminal) return terminal;
                    if (expired()) return stop('budget', request.input);
                    throw error;
                }
                if (terminal) return terminal;
                if (expired() || !charge(found?.bytes)) return stop('budget', request.input);
                if (!found.complete || found.candidates.length !== 1 || !targets.includes(found.candidates[0].type))
                    return stop(found.status === 'budget' ? 'budget' : 'unresolved-target-type', request.input);
                type = found.candidates[0].type;
                step.resolution = {type, bytes: found.bytes};
            }
            next = {entity: values[0], type, attribute: path[linked.length]};
            return undefined;
        },
        outcome() {
            if (paused && clock() >= paused.expires) return stop('expired-record-selection', paused.input);
            return paused ? view({status: 'paused', input: paused.input, choices: paused.choices}) : terminal;
        },
        dispose() {
            clearTimer(timer);
            if (!terminal) controller.abort();
            if (paused) finish({status: 'cancelled'});
        },
    });
}
