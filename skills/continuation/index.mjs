import { checkSemanticGoal } from '../../lib/semantic-goal.mjs';
import { parseSop } from '../../lib/sop.mjs';
import { isRef, stableKey, unboxData } from '../../lib/terms.mjs';
import { matchesDatatype } from '../../lib/types.mjs';
import { decodeValueReference, emitSemantic } from '../../lib/values.mjs';
import { cognitiveRequest } from '../../tools/default/catalog.mjs';
import { interpretInputAnswer } from '../clarification/index.mjs';

const ref = id => ({ $ref: id });
const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const readonly = tool => ['read', 'pure'].includes(tool?.kind);
const nounReferences = new Set(['that', 'it', 'same']);
const modifiers = new Set(['again', 'instead']);
const number = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/iu;
const keysWithin = (wire, keys) => Object.keys(wire).every(key => ['id', 'type', ...keys].includes(key));
const equal = (left, right) => stableKey(left) === stableKey(right);

function syntaxWires(source) {
    if (!Array.isArray(source) || source.length !== 1 || typeof source[0] !== 'string' || source[0].length > 16384) return null;
    const { wires } = parseSop(source[0]);
    return wires.length > 0 && wires.length <= 32 && new Set(wires.map(wire => wire.id.$ref)).size === wires.length
        ? wires : null;
}

function syntaxGraph(wires, root) {
    const byId = new Map(wires.map(wire => [wire.id.$ref, wire])), used = new Set([root.id.$ref]);
    function pick(value, type, keys) {
        const wire = byId.get(value?.$ref);
        if (!wire || used.has(wire.id.$ref) || wire.type !== type || !keysWithin(wire, keys)) return undefined;
        used.add(wire.id.$ref);
        return wire;
    }
    function terms(reference) {
        const node = byId.get(reference?.$ref);
        if (node?.type === 'syntax.coordination') {
            const group = pick(reference, 'syntax.coordination', ['conjunct', 'conjunction']);
            const conjuncts = list(group?.conjunct);
            if (!group || group.conjunction !== 'and' || conjuncts.length < 2) return null;
            const values = conjuncts.map(numericTerm);
            return values.includes(null) ? null : values;
        }
        const value = numericTerm(reference);
        return value === null ? null : [value];
    }
    function numericTerm(reference) {
        const node = pick(reference, 'syntax.nominal', ['head']);
        return typeof node?.head === 'string' && number.test(node.head) && Number.isFinite(Number(node.head))
            ? Number(node.head) : null;
    }

    return { byId, pick, terms, complete: () => used.size === wires.length };
}

function selectedSyntax(source) {
    const wires = syntaxWires(source);
    if (!wires) return null;
    const [root] = wires;
    if (root.type !== 'syntax.clause' || root.form !== 'imperative' || !keysWithin(root, ['form', 'verb', 'modifier', 'complement']) ||
        typeof root.verb !== 'string') return null;
    const verb = root.verb.toLowerCase(), modifier = root.modifier?.toLowerCase?.();
    const initialNow = modifier === 'now';
    const cue = initialNow ? undefined : modifier;
    if (root.modifier !== undefined && !initialNow && !modifiers.has(cue)) return null;
    const { byId, pick, terms, complete } = syntaxGraph(wires, root);

    let antecedent, values, prefix, suffix;
    if (verb === 'use' && cue === 'instead') {
        values = terms(root.complement);
        prefix = 'use';
        suffix = 'instead';
    } else {
        if (root.complement !== undefined) {
            const noun = pick(root.complement, 'syntax.nominal', ['head', 'dependent']);
            if (!nounReferences.has(noun?.head?.toLowerCase?.())) return null;
            antecedent = noun.head.toLowerCase();
            if (noun.dependent !== undefined && (antecedent !== 'same' || noun.dependent.toLowerCase?.() !== 'the')) return null;
        }
        if (!(verb === 'repeat' || verb === 'do' && (antecedent === 'same' || antecedent && cue === 'again') ||
            ['try', 'run'].includes(verb) && cue === 'again') || cue === 'instead') return null;
        const relations = wires.filter(wire => wire.type === 'syntax.relation' && wire.from?.$ref === root.id.$ref);
        if (relations.length !== 1) return null;
        const relation = pick(relations[0].id, 'syntax.relation', ['from', 'to', 'marker']);
        if (!relation) return null;
        let connector;
        if (relation.marker?.toLowerCase?.() === 'with' ||
            antecedent === 'same' && relation.marker?.toLowerCase?.() === 'for') {
            connector = relation.marker.toLowerCase();
            values = terms(relation.to);
        } else if (relation.marker === undefined) {
            const clause = pick(relation.to, 'syntax.clause', ['form', 'verb', 'complement']);
            if (clause?.form !== 'nonfinite' || clause.verb?.toLowerCase?.() !== 'using') return null;
            connector = 'using';
            values = terms(clause.complement);
        } else {
            return null;
        }
        const nominal = antecedent === 'same' && byId.get(root.complement.$ref).dependent ? 'the same' : antecedent;
        prefix = [initialNow ? 'now' : '', verb, nominal, cue, connector].filter(Boolean).join(' ');
        return values && complete() ? { verb, cue, antecedent, connector, prefix, values } : null;
    }
    return values && complete() ? { verb, cue, prefix, suffix, values } : null;
}

function selectedGoal(source, syntax, boundReferent) {
    if (typeof source !== 'string' || source.length > 16384 || !checkSemanticGoal(source).ok) return null;
    const { wires } = parseSop(source);
    const [root] = wires;
    if (root.type !== 'semantic-goal.task' || root.concept !== syntax.verb || root.agent !== 'assistant' ||
        !keysWithin(root, ['concept', 'agent', 'theme', 'instrument', 'accompanier', 'frequency', 'manner', 'inferred'])) return null;
    if (root.frequency !== undefined && root.frequency !== syntax.cue ||
        root.manner !== undefined && root.manner !== syntax.cue ||
        syntax.cue && root.frequency !== syntax.cue && root.manner !== syntax.cue) return null;
    const byId = new Map(wires.map(wire => [wire.id.$ref, wire]));
    const used = new Set([root.id.$ref]);
    const semantic = [];
    let linkedUse = false, linkedAntecedent = false;
    for (const term of list(root.theme)) {
        if (typeof term === 'number' && (syntax.verb === 'use' || syntax.connector === 'for')) { semantic.push(term); continue; }
        const wire = byId.get(term?.$ref);
        if (!wire || used.has(wire.id.$ref)) return null;
        const inferredReply = ['that','it'].includes(syntax.antecedent) &&
            wire.concept === 'reply' && wire.possessor === 'assistant' &&
            equal(list(wire.inferred).slice().sort(), ['concept','possessor']) && keysWithin(wire,['concept','possessor','inferred']);
        if (syntax.antecedent && !linkedAntecedent && wire.type === 'semantic-goal.query' &&
            (inferredReply || ['that', 'it'].includes(syntax.antecedent) && boundReferent(wire) || (syntax.antecedent === 'same' ? wire.concept === 'same' && keysWithin(wire, ['concept']) :
                wire.quantity === 1 && wire.animacy === 'nonhuman' && keysWithin(wire, ['quantity', 'animacy'])))) {
            linkedAntecedent = true;
        } else if (syntax.connector === 'using' && !linkedUse && wire.type === 'semantic-goal.task' &&
            wire.concept === 'use' && wire.agent === 'assistant' && keysWithin(wire, ['concept', 'agent', 'theme'])) {
            linkedUse = true;
            semantic.push(...list(wire.theme));
        } else {
            return null;
        }
        used.add(wire.id.$ref);
    }
    if (Boolean(syntax.antecedent) !== linkedAntecedent || (syntax.connector === 'using') !== linkedUse ||
        (root.instrument !== undefined && root.accompanier !== undefined) ||
        (syntax.connector !== 'with' && (root.instrument !== undefined || root.accompanier !== undefined))) return null;
    semantic.push(...list(root.instrument ?? root.accompanier));
    return used.size === wires.length && semantic.every(value => typeof value === 'number') && equal(semantic, syntax.values) ? semantic : null;
}

function replacementText(text, syntax) {
    if (typeof text !== 'string' || text.length > 5000) return null;
    const normalized = text.trim().replace(/\s+/gu, ' ').replace(/[.!?]$/u, '');
    const prefix = syntax.prefix + ' ';
    const suffix = syntax.suffix ? ' ' + syntax.suffix : '';
    if (!normalized.toLowerCase().startsWith(prefix) || !normalized.toLowerCase().endsWith(suffix)) return null;
    return normalized.slice(prefix.length, suffix ? -suffix.length : undefined).trim();
}

function cognitiveInput(source, tool) {
    const checked = checkSemanticGoal(source);
    if (!checked.ok) return undefined;
    const { wires } = parseSop(source);
    const [root] = wires;
    if (root.type !== 'semantic-goal.task' || root.concept !== tool || root.agent !== 'assistant' ||
        !keysWithin(root, ['concept', 'agent', 'theme']) || !isRef(root.theme)) return undefined;
    const used = new Set();
    const decoded = decodeValueReference(root.theme, wires, { used });
    return decoded.handled && used.size === wires.length - 1 ? unboxData(decoded.value) : undefined;
}

function requiredOperand(tool, catalog) {
    const port = tool.params.find(param => param.name === 'input');
    const shape = catalog.types.get(port?.datatype);
    if (shape?.kind !== 'record') return null;
    const required = [...shape.fields].filter(([, field]) => field.required);
    if (required.length !== 1) return null;
    const [name, field] = required[0];
    return { name, datatype: field.datatype, record: port.datatype };
}
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function answerValue(source) {
    const { wires } = parseSop(source);
    const field = wires[0].theme;
    const decoded = isRef(field) ? decodeValueReference(field, wires) : null;
    return decoded?.handled ? unboxData(decoded.value) : field;
}

function explicitValues(text, expected) {
    const parts = text.split(/,?\s+and\s+|,\s+/iu);
    return parts.every(part => number.test(part) && Number.isFinite(Number(part))) &&
        equal(parts.map(Number), expected);
}

// A nominal can identify a computation only if the resulting query binds to a
// declared tool and all of its actual operands are accounted for.
function nominalComputation(concept, values, { catalog, ground, tools }) {
    if (typeof concept !== 'string' || !/^[\p{L}][\p{L} -]{0,63}$/u.test(concept) ||
        !values.length || !values.every(Number.isFinite)) return null;
    const projection = emitSemantic([
        { id: ref('compute'), type: 'semantic-goal.query', concept: 'compute', theme: ref('operation'), topic: values },
        { id: ref('operation'), type: 'semantic-goal.query', concept: concept.toLowerCase() },
    ]);
    const plan = ground(projection);
    const tool = tools.get(plan.tool);
    if (plan.status !== 'grounded' || !readonly(tool)) return null;
    const editable = requiredOperand(tool, catalog);
    const input = cognitiveInput(plan.requestText, plan.intent ?? plan.tool);
    if (!editable || !isRecord(input) || Object.keys(input).length !== 1 ||
        !equal(list(input[editable.name]), values) || !matchesDatatype(input, editable.record, catalog.types)) return null;
    return { plan, input, projection };
}

function selectedFragment(source, syntax, text) {
    const wires = syntaxWires(syntax);
    if (!wires || !checkSemanticGoal(source).ok) return null;
    const roots = wires.filter(wire => wire.type === 'syntax.clause' && wire.form === 'fragment');
    const [root] = roots;
    if (roots.length !== 1 || !keysWithin(root, ['form', 'complement'])) return null;
    const { pick, terms, complete } = syntaxGraph(wires, root);
    const complements = list(root.complement);
    if (complements.length < 1 || complements.length > 2) return null;
    const nominal = pick(complements[0], 'syntax.nominal', ['head']);
    if (typeof nominal?.head !== 'string') return null;
    let operand = complements[1];
    if (!operand) {
        const relation = wires.find(wire => wire.type === 'syntax.relation' && equal(wire.from, nominal.id));
        operand = pick(relation?.id, 'syntax.relation', ['from', 'to'])?.to;
    }
    const values = terms(operand);
    if (!values || !complete()) return null;
    const { wires: goal } = parseSop(source);
    const [node] = goal;
    if (goal.length !== 1 || node.type !== 'semantic-goal.query' || !keysWithin(node, ['name', 'property']) ||
        node.name?.toLowerCase?.() !== nominal.head.toLowerCase()) return null;
    const properties = list(node.property);
    if (properties.length && (!properties.every(term => typeof term === 'string' && number.test(term)) ||
        !equal(properties.map(Number), values))) return null;
    const replacement = replacementText(text, { prefix: nominal.head.toLowerCase() });
    return replacement && explicitValues(replacement, values) ? { concept: nominal.head, values } : null;
}

export function createContinuationGrounder({ catalog, ground }) {
    if (!catalog?.types || !Array.isArray(catalog.tools) || typeof ground !== 'function')
        throw new TypeError('A compiled catalog and symbolic grounder are required');
    const tools = new Map(catalog.tools.map(tool => [tool.name, tool]));
    const contract = { catalog, ground, tools };
    const continuations = new WeakMap();
    let prior, queued, pending;
    let proposal = new WeakMap();
    function beginTurn() {
        pending = queued;
        queued = undefined;
        proposal = new WeakMap();
    }
    function retainPending(result) {
        const candidate = proposal.get(result);
        if (!candidate || queued) return false;
        proposal.delete(result);
        queued = candidate;
        return true;
    }

    function takePending({ plan, response } = {}) {
        const saved = pending;
        pending = undefined;
        const name = plan?.tool, tool = tools.get(name), question = response?.question;
        if (!saved || !readonly(tool) || response?.status !== 'needs_input' || question?.kind !== 'value' ||
            response.result?.calls?.length) return null;
        try {
            const editable = requiredOperand(tool, catalog);
            const input = cognitiveInput(plan.requestText, name);
            if (!editable || !isRecord(input) || Object.keys(input).length ||
                !equal(input, cognitiveInput(response.effectiveRequestText, name)) ||
                question.datatype !== editable.datatype || question.role !== 'theme' ||
                question.inputPath !== '/' + editable.name || parseSop(question.circuit).wires[0]?.topic !== name)
                return null;
            const answer = interpretInputAnswer(saved.replacement, question, { catalog });
            if (!answer.ok) return null;
            const value = answerValue(answer.sop);
            if (!equal(list(value), saved.values) || !matchesDatatype({ [editable.name]: value }, editable.record, catalog.types))
                return null;
            return { ...answer, evidence: { tool: name, operand: editable.name, value,
                syntax: saved.syntax, semanticGoal: saved.semanticGoal } };
        } catch {
            return null;
        }
    }

    function observe({ plan, response } = {}) {
        const previous = prior;
        prior = undefined;
        const receipt = response?.observation;
        const name = plan?.intent ? receipt?.tool : plan?.tool;
        const tool = tools.get(name), intent = plan?.intent;
        if (!readonly(tool) || response?.status !== 'solved' || receipt?.tool !== name ||
            receipt.status !== 'ok' || receipt.complete !== true || receipt.usable !== true) return;
        try {
            const input = cognitiveInput(plan.requestText, intent ?? name);
            if (!input || !equal(input, receipt.input) ||
                !equal(input, cognitiveInput(response.effectiveRequestText, intent ?? name))) return;
            const calls = response.result?.calls ?? [];
            const [call] = calls;
            if (calls.length !== 1 || call.tool !== name || !equal(call.args?.input, input) ||
                typeof call.operation !== 'string' || typeof response.result.executionId !== 'string' ||
                !response.result?.observations?.some(observed => observed.tool === name && observed.operation === call.operation)) return;
            const editable = requiredOperand(tool, catalog);
            if (editable && isRecord(input) && Object.keys(input).length === 1 && Object.hasOwn(input, editable.name)) {
                const inherited = previous && continuations.get(plan) === previous ? previous.lineage : [];
                const verified = { input, operation: call.operation, execution: response.result.executionId };
                prior = { name, intent, editable, ...verified, lineage: [verified, ...inherited].slice(0, 8) };
            }
        } catch {
            // A malformed or unavailable observation cannot become an antecedent.
        }
    }

    function groundContinuation(source, { syntax, text } = {}) {
        try {
            const reading = selectedSyntax(syntax);
            if (!reading) {
                const fragment = selectedFragment(source, syntax, text);
                const computed = fragment && nominalComputation(fragment.concept, fragment.values, contract);
                return computed ? { ...computed.plan, evidence: { syntax: syntax[0], semanticGoal: source,
                    projection: computed.projection } } : { status: 'unmatched', reason: 'unsupported-continuation-syntax' };
            }
            let referent;
            const values = selectedGoal(source, reading, wire => {
                if (!prior || !keysWithin(wire, ['concept', 'possessor'])) return false;
                const computation = nominalComputation(wire.concept, list(wire.possessor), contract);
                if (!computation || (prior.intent ? computation.plan.intent !== prior.intent : computation.plan.tool !== prior.name))
                    return false;
                referent = prior.lineage.find(rec => equal(rec.input, computation.input));
                return Boolean(referent);
            });
            if (!values) return { status: 'unmatched', reason: 'replacement-not-preserved-in-semantic-goal' };
            const replacement = replacementText(text, reading);
            if (!replacement) return { status: 'unmatched', reason: 'replacement-not-explicit-in-text' };
            if (!prior) {
                if (!explicitValues(replacement, values)) return { status: 'unmatched', reason: 'replacement-evidence-disagrees' };
                const result = { status: 'needs_input', reason: 'missing-fresh-continuation-antecedent',
                    message: 'Which operation should I apply to these numbers? Name the operation to use.' };
                proposal.set(result, { replacement, values, syntax: syntax[0], semanticGoal: source });
                return result;
            }
            const { name: tool, intent, editable, operation, execution } = prior;
            const circuit = emitSemantic([{ id: ref('operand'), type: 'semantic-goal.query',
                concept: 'argument-value', property: editable.datatype, topic: tool }]);
            const parsed = interpretInputAnswer(replacement, {
                id: 'continuation_operand', kind: 'value', circuit, datatype: editable.datatype, inputPath: '/' + editable.name,
            }, { catalog });
            if (!parsed.ok) return { status: 'unmatched', reason: 'replacement-does-not-satisfy-operand-schema' };
            const operandValue = answerValue(parsed.sop);
            const input = { [editable.name]: operandValue };
            if (!equal(values, list(operandValue)) || !matchesDatatype(input, editable.record, catalog.types))
                return { status: 'unmatched', reason: 'replacement-evidence-disagrees' };
            const requestText = cognitiveRequest(intent ?? tool, input);
            const validated = intent
                ? (catalog.intents.has(intent) && checkSemanticGoal(requestText).ok
                    ? {status:'grounded',tool,intent,requestText} : {status:'unmatched'})
                : ground(requestText);
            if (validated.status !== 'grounded' || validated.tool !== tool)
                return { status: 'unmatched', reason: 'replacement-rejected-by-symbolic-grounder' };
            const result = { ...validated, skill: 'replace-input', evidence: {
                previousExecution: execution, previousOperation: operation, operand: editable.name,
                datatype: editable.datatype, value: operandValue, syntax: syntax[0], semanticGoal: source,
                ...(referent && { referencedExecution: referent.execution, referencedOperation: referent.operation }),
            } };
            continuations.set(result, prior);
            return result;
        } catch {
            return { status: 'unmatched', reason: 'invalid-continuation-evidence' };
        }
    }
    return { ground: groundContinuation, observe, beginTurn, retainPending, takePending };
}
