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
function nominalLabel(wire, ownerRole) {
    if (wire?.type !== 'semantic-goal.query') return undefined;
    const slots = wire.slots;
    if (!ownerRole && slots.length && slots.every(slot => slot.key === 'name' && slot.kind === 'string')) {
        return slots.map(slot => slot.value).join(' ');
    }
    if (slots.some(slot => !(slot.key === 'concept' || slot.key === 'property' ||
        slot.key === ownerRole))) return undefined;
    if (!validPart(wire.attrs.concept)) return undefined;
    const modifiers = slots.filter(slot => slot.key === 'property');
    if (!modifiers.every(slot => slot.kind === 'string' && validPart(slot.value))) return undefined;
    return [...modifiers.map(slot => slot.value),wire.attrs.concept].join(' ');
}

const unmatched = () => ({status:'unmatched'});

function checkedQuery(sop) {
    if (typeof sop!=='string' || sop.length>8192) return null;
    const check=checkSemanticGoal(sop);
    if (!check.ok) return null;
    const wires=new Map(check.wires.map(wire=>[wire.id,wire]));
    const root=wires.get(check.root);
    return root?.type==='semantic-goal.query' ? {root,wires} : null;
}

function presentPossessor(wire,{split=false}={}) {
    if (wire?.type!=='semantic-goal.query' || wire.attrs.concept!=='have' ||
        wire.attrs.tense!=='present' || !wire.attrs.agent?.$ref ||
        wire.slots.length!==(split?4:3) || (split && wire.attrs.polarity!=='asked')) return null;
    return wire.attrs.agent.$ref;
}

function propertyLabel(wire,relation) {
    if (!wire) return undefined;
    return nominalLabel({...wire,slots:wire.slots.filter(slot=>slot!==relation)});
}

function projectRelationalMeaning(sop,{allowWhole=false,maxDepth=maxHops}={}) {
    const checked=checkedQuery(sop);
    if (!checked) return null;
    const {wires}=checked;
    let cursor=checked.root, envelope;
    const links=cursor.slots.filter(slot=>slot.key==='property' && slot.kind==='ref');
    if (links.length) {
        if (links.length!==1) return null;
        const [link]=links;
        const have=wires.get(link.value.$ref);
        const possessor=presentPossessor(have);
        const property=propertyLabel(cursor,link);
        if (!possessor || !validPart(property)) return null;
        wires.delete(cursor.id);
        wires.delete(have.id);
        return walkOwnership(wires,wires.get(possessor),[property],'possession',allowWhole,maxDepth);
    }
    if (cursor.attrs.concept==='tell') {
        if (cursor.attrs.agent!=='assistant' || cursor.attrs.recipient!=='user' ||
            cursor.slots.length!==4 || !cursor.attrs.theme?.$ref) return null;
        envelope='tell';
        wires.delete(cursor.id);
        cursor=wires.get(cursor.attrs.theme.$ref);
    } else if (cursor.attrs.concept==='be') {
        const themes=cursor.slots.filter(slot=>slot.key==='theme');
        const owner=themes.find(slot=>slot.kind==='ref');
        if (cursor.attrs.tense!=='present' || cursor.slots.length!==4 ||
            themes.length!==2 || !owner || !themes.some(slot=>slot.kind==='atom'&&slot.value==='asked')) return null;
        envelope='copula';
        wires.delete(cursor.id);
        cursor=wires.get(owner.value.$ref);
    }
    return walkOwnership(wires,cursor,[],envelope,allowWhole,maxDepth);
}

function walkOwnership(wires,cursor,attributes,envelope,allowWhole,maxDepth=maxHops) {
    while (cursor && attributes.length<maxDepth) {
        const owners=cursor.slots.filter(slot=>slot.key==='possessor'||allowWhole&&slot.key==='whole');
        if (owners.length!==1) return null;
        const owner=owners[0], label=nominalLabel(cursor,owner.key);
        if (!validPart(label)) return null;
        attributes.push(label);
        wires.delete(cursor.id);
        if (owner.kind==='string' && validPart(owner.value)) {
            return wires.size===0 && attributes.length>=2 ? {entity:owner.value,attributes:attributes.reverse(),envelope} : null;
        }
        if (owner.kind!=='ref') return null;
        cursor=wires.get(owner.value.$ref);
        const entity=nominalLabel(cursor);
        if (validPart(entity)) {
            wires.delete(cursor.id);
            return wires.size===0 && attributes.length>=2 ? {entity,attributes:attributes.reverse(),envelope} : null;
        }
    }
    return null;
}

function projectPossessionFragments(sops) {
    if (sops.length!==2) return null;
    const fragments=sops.map(checkedQuery);
    if (fragments.some(fragment=>!fragment)) return null;
    const [property,participant]=fragments[0].root.attrs.concept==='have' ? fragments.reverse() : fragments;
    const label=property.wires.size===1 && nominalLabel(property.root);
    const possessor=presentPossessor(participant.root,{split:true});
    if (!validPart(label) || !possessor) return null;
    participant.wires.delete(participant.root.id);
    return walkOwnership(participant.wires,participant.wires.get(possessor),[label],'possession',true);
}

const plan = (sop,entity,attributes,projection) => ({status:'grounded',tool:catalogTool,skill:'relational-proof',
    input:{entity,attributes},evidence:{...(Array.isArray(sop) ? {originalSemanticGoals:sop} : {originalSemanticGoal:sop}),projection}});

/** A trusted complete semantic circuit is sufficient without the reader's syntax or original text. */
export function groundRelationalSemantic(sop,{maxDepth=maxHops}={}) {
    const projected=projectRelationalMeaning(sop,{maxDepth});
    return projected ? plan(sop,projected.entity,projected.attributes,projected.envelope==='possession'?'semantic-possession':'semantic') : unmatched();
}

/** Independently corroborate an upstream meaning with the surface and supplied syntax. */
export function groundRelationalProof(sop,{text,syntax,syntaxAssist=true}={}) {
    if (!syntaxAssist) return groundRelationalSemantic(sop);
    const syntaxPath=readRelationalSyntax(text,syntax,validPart,maxHops);
    const witness=syntaxPath?.witness ?? (!syntax ? textPath(text) : null);
    const split=Array.isArray(sop);
    const projected=witness && (split
        ? syntaxPath?.possession && syntaxPath.split && projectPossessionFragments(sop)
        : projectRelationalMeaning(sop,{allowWhole:Boolean(syntaxPath)}));
    if (!projected || Boolean(syntaxPath?.possession)!==(projected.envelope==='possession')) return unmatched();
    if (syntaxPath?.possession) {
        if (syntaxPath.split!==split) return unmatched();
    } else if (syntaxPath) {
        const {arguments:participants,verb,auxiliary,form,punctuation}=syntaxPath;
        if (projected.envelope==='tell') {
            const subject=participants.find(role=>role.role==='subject');
            const recipient=participants.find(role=>role.role==='complement');
            const interrogative=form==='interrogative' && punctuation==='?' && subject?.word==='you' &&
                ['can','could','would','will'].includes(auxiliary) && participants.length===2;
            const imperative=form==='imperative' && punctuation!=='?' && !auxiliary && !subject && participants.length===1;
            if (verb!=='tell' || recipient?.word!=='me' || !(interrogative||imperative)) return unmatched();
        } else {
            const question=participants[0];
            if (form!=='interrogative' || punctuation!=='?' || auxiliary || !['is','are'].includes(verb) ||
                participants.length!==1 || question.word!=='what') return unmatched();
        }
    } else if (projected.envelope) return unmatched();
    const projectedPath=[projected.entity,...projected.attributes];
    if (projectedPath.length!==witness.length ||
        projectedPath.some((label,i)=>canonical(label)!==canonical(witness[i]))) return unmatched();
    return plan(sop,witness[0],witness.slice(1),syntaxPath?'syntax-assisted':'surface-corroborated');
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
