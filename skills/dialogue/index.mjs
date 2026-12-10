import {isHistorySelectionRequest} from './history-reference.mjs';
import {summarizeSelectionTool} from '../history-selection/index.mjs';
import {isLocalScope, localScopeWitnesses} from './local-scope.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {cognitiveRequest} from '../../tools/default/index.mjs';

const QUERY = 'semantic-goal.query';
const TASK = 'semantic-goal.task';
const types = new Map([
    ['fact', 'memory.list-facts'],
    ['question', 'question.list'],
    ['task', 'task.list'],
    ['conflict', 'memory.find-conflicts'],
    ['contradiction', 'memory.find-conflicts'],
    ['turn', 'history.list-turns'],
]);
const summaries = new Set(['history', 'conversation', 'chat', 'session']);
const tools = new Set([...types.values(), 'history.summarize']);
const readActions = new Set(['list', 'show', 'display', 'enumerate', 'retrieve', 'find']);
const summarizeActions = new Set(['summarize', 'recap']);
const references = new Set(['it', 'they', 'them', 'those', 'these', 'one', 'ones', 'same']);
const localScopes = new Set(['workspace', 'conversation', 'session', 'chat']);
const localDeterminers = new Set(['the', 'this', 'current', 'present', 'our']);
const neutralTime = new Set(['now', 'currently', 'still', 'so far', 'to date']);
const neutralFrequency = new Set(['again', 'once more']);
const recordProperties = new Set(['current', 'recorded', 'stored']);
const questionStatus = new Map([
    ['open', 'open'], ['unresolved', 'open'], ['unanswered', 'open'], ['pending', 'open'], ['outstanding', 'open'],
    ['resolved', 'resolved'], ['answered', 'resolved'], ['closed', 'resolved'],
]);
const taskStatus = new Map(['active', 'suspended', 'completed', 'cancelled'].map(status => [status, status]));
const statusByTool = new Map([['question.list', questionStatus], ['task.list', taskStatus]]);
const participant = (slot, name) => slot.kind === 'atom' && slot.value === name;
const items = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const detWords = new Set(['the', 'this', 'these', 'those', 'all', 'any', 'which', 'what']);
const syntaxTypes = new Map([
    ...types, ['facts', types.get('fact')], ['questions', types.get('question')], ['tasks', types.get('task')],
    ['conflicts', types.get('conflict')], ['contradictions', types.get('contradiction')], ['turns', types.get('turn')],
]);

function syntaxEvidence(source, tool, scopeEvidence, projected) {
    const documents = items(source).filter(Boolean);
    if (!documents.length)
        return {safe: true, referential: false};
    for (const doc of documents) {
        let wires;
        try {
            wires = parseSop(doc).wires;
        } catch {
            return {safe: false, referential: false};
        }
        const byId = new Map(wires.map(wire => [wire.id.$ref, wire]));
        let referential = false, hasCategory = false;
        for (const wire of wires) {
            if (wire.type === 'syntax.clause' && wire.negation)
                return {safe: false, referential: false};
            if (wire.type === 'syntax.relation') {
                if(tool==='memory.list-facts' && scopeEvidence.has(wire.id.$ref))continue;
                const target = byId.get(wire.to?.$ref);
                const parent = byId.get(wire.from?.$ref);
                const marker = lower(wire.marker);
                const inCurrentScope = isLocalScope(wire, target);
                const nominalList = marker === 'of' && lower(parent?.head) === 'list' && syntaxTypes.get(lower(target?.head)) === tool;
                if (!inCurrentScope && !nominalList && !(marker === 'for' && lower(target?.head) === 'me'))
                    return {safe: false, referential: false};
                continue;
            }
            if (wire.type !== 'syntax.nominal')
                continue;
            const noun = lower(wire.head);
            if (tool === 'history.summarize' && summaries.has(noun) &&
                !items(wire.dependent).every(value => {
                    const word = lower(value);
                    return detWords.has(word) || localDeterminers.has(word) ||
                        scopeEvidence.has(`compound:${noun}:${word}`);
                }))
                return {safe: false, referential: false};
            const nominalTool = syntaxTypes.get(noun);
            if (nominalTool) {
                if (nominalTool !== tool)
                    return {safe: false, referential: false};
                hasCategory = true;
                const acceptedStatus = statusByTool.get(nominalTool);
                const modifiers = items(wire.dependent).map(lower);
                const syntaxStatuses = new Set(modifiers.filter(word => acceptedStatus?.has(word))
                    .map(word => acceptedStatus.get(word)));
                if (!modifiers.every(word => {
                    return detWords.has(word) || recordProperties.has(word) || acceptedStatus?.has(word) ||
                        scopeEvidence.has(`compound:${noun}:${word}`) ||
                        word === 'only' && syntaxStatuses.size === 1 && syntaxStatuses.has(projected?.input.status) ||
                        tool === 'history.list-turns' && word === 'previous' && scopeEvidence.has('history-previous');
                })) return {safe: false, referential: false};
            }
            referential ||= references.has(noun);
        }
        if (referential && !hasCategory)
            return {safe: true, referential: true};
    }
    return {safe: true, referential: false};
}

function assessGoal(wires, prior, scopeEvidence) {
    const root = wires[0];
    if (!root)
        return null;
    const byId = new Map(wires.map(wire => [wire.id, wire]));
    const marked = new Set([root.id]);
    const attrs = root.attrs;
    const fetch = readActions.has(attrs.concept);
    const summarize = summarizeActions.has(attrs.concept);
    const followup = root.type === 'semantic-goal.answer' && attrs.focus === 'only';
    if (![QUERY, TASK].includes(root.type) && !followup)
        return null;

    const dereference = slot => slot.kind === 'ref' ? byId.get(slot.value.$ref) : undefined;
    const theme = root.slots.find(slot => slot.key === 'theme');
    const subject = fetch || summarize ? dereference(theme ?? {}) : root;
    const kind = subject?.attrs.concept ?? theme?.value;
    const semanticReference = typeof kind === 'string' && references.has(kind) ||
        subject && subject.id !== root.id && subject.attrs.concept === undefined;
    if (subject) marked.add(subject.id);

    const referenced = Boolean(semanticReference || followup);
    if (referenced && !prior)
        return {referenced};
    const tool = summarize && summaries.has(kind) ? 'history.summarize' : referenced ? prior.tool : types.get(kind);
    if (!tool || (!fetch && !summarize && root.type !== QUERY && !followup))
        return null;
    const input = referenced ? {...prior.input} : {};
    const statuses = new Set();
    const supportedStatuses = statusByTool.get(tool);

    function recordStatus(value) {
        const status = supportedStatuses?.get(lower(value));
        if (!status) return false;
        statuses.add(status);
        return true;
    }

    function scope(slot) {
        const node = dereference(slot);
        if (!node)
            return localScopes.has(lower(slot.value));
        if (!localScopes.has(node.attrs.concept) ||
            !node.slots.every(value => ['concept', 'inferred'].includes(value.key) ||
                value.key === 'property' && localDeterminers.has(lower(value.value)) ||
                value.key === 'possessor' && participant(value, 'user') && scopeEvidence.has('shared-local-scope')))
            return false;
        marked.add(node.id);
        return true;
    }

    function property(slot) {
        if (tool==='history.list-turns' && slot.value==='previous' && scopeEvidence.has('history-previous'))return true;
        if (recordProperties.has(lower(slot.value)) || recordStatus(slot.value))
            return true;
        const node = dereference(slot);
        if (!node)
            return false;
        if (node.slots.every(value => ['concept', 'inferred'].includes(value.key)) && recordStatus(node.attrs.concept)) {
            marked.add(node.id);
            return true;
        }
        const predicate = node.attrs.concept;
        if(tool==='memory.list-facts' && predicate==='know' && scopeEvidence.has('known-workspace-fact') &&
           node.slots.some(s=>s.key==='agent' && participant(s,'assistant')) &&
           node.slots.every(s=>s.key==='concept' || s.key==='tense' && s.value==='present' || s.key==='agent' && participant(s,'assistant'))){
            marked.add(node.id); return true;
        }
        if(tool==='memory.list-facts' && ['save','store','record'].includes(predicate) && scopeEvidence.has('stored-local-fact') &&
           node.slots.some(s=>s.key==='location') && node.slots.every(s=>s.key==='concept' || s.key==='location' && scope(s))){
            marked.add(node.id); return true;
        }
        const statusPredicate = ['be', 'remain', 'stay'].includes(predicate) && node.slots.every(value =>
            ['concept', 'inferred'].includes(value.key) || value.key === 'tense' && value.value === 'present' ||
            ['property', 'manner'].includes(value.key) && supportedStatuses?.has(lower(value.value)));
        if (!statusPredicate)
            return false;
        const values = node.slots.filter(value => ['property', 'manner'].includes(value.key));
        if (!values.length)
            return false;
        for (const value of values) recordStatus(value.value);
        marked.add(node.id);
        return true;
    }

    function followupTopic(slot) {
        const node = dereference(slot);
        if (!node || node.attrs.concept !== 'reply' ||
            !node.slots.every(value => ['concept', 'inferred'].includes(value.key) ||
                value.key === 'possessor' && participant(value, 'assistant')))
            return false;
        marked.add(node.id);
        return true;
    }

    function supersededSource(slot) {
        const node = dereference(slot);
        if (!node || typeof node.attrs.concept !== 'string' ||
            !node.slots.every(value => ['concept', 'inferred'].includes(value.key)))
            return false;
        marked.add(node.id);
        return true;
    }

    function compoundScopeProperty(wire, value) {
        const noun = wire.attrs.concept;
        return wire === subject && (scopeEvidence.has(`compound:${noun}:${value}`) ||
            scopeEvidence.has(`compound:${noun}s:${value}`));
    }

    function splitHistoryScope(slot) {
        const node = dereference(slot);
        return tool === 'history.list-turns' &&
            scopeEvidence.has(`split-history-compound:${node?.attrs.concept}`) && scope(slot);
    }

    function allowed(slot, wire) {
        const {key, value, kind: lexicalKind} = slot;
        if (['concept', 'inferred'].includes(key)) return true;
        if (key === 'agent' && wire === root) return participant(slot, 'assistant');
        if (key === 'recipient' && wire === root) return participant(slot, 'user') || splitHistoryScope(slot);
        if (key === 'theme' && wire === root && (fetch || summarize)) return slot === theme;
        if (key==='theme' && wire===subject && wire!==root && tool==='history.list-turns' && scopeEvidence.has('shared-local-scope'))return scope(slot);
        if (key==='manner' && wire===root && tool==='history.list-turns' && value==='far' && scopeEvidence.has('history-to-date'))return true;
        if (key === 'quantity') return lexicalKind === 'atom' && ['all', 'several'].includes(value);
        if (key === 'polarity') return wire === root && root.type === QUERY && value === 'asked';
        if (key === 'tense') return value === 'present';
        if (key === 'property') return property(slot) || compoundScopeProperty(wire, value);
        if (key === 'possessor' && wire === subject && tool === 'history.summarize')
            return participant(slot, 'user') && scopeEvidence.has('shared-history-compound');
        if (key === 'location' || key === 'whole') return scope(slot);
        if (key === 'source' && scopeEvidence.has('local-scope-correction')) return supersededSource(slot);
        if (key === 'time') return neutralTime.has(lower(value));
        if (key === 'frequency') return neutralFrequency.has(lower(value));
        if (key === 'manner') return lower(value) === 'please' || neutralTime.has(lower(value)) || recordStatus(value) ||
            wire === root && value === 'instead' && scopeEvidence.has('local-scope-correction');
        if (key === 'focus' && followup) return value === 'only';
        if (key === 'topic' && followup) return followupTopic(slot);
        return false;
    }

    if (!(subject && subject !== root ? [root, subject] : [root]).every(wire => wire.slots.every(slot => allowed(slot, wire))) ||
        marked.size !== wires.length || statuses.size > 1 || (followup && statuses.size !== 1))
        return null;
    if (followup && attrs.concept !== undefined && !references.has(attrs.concept) && types.get(attrs.concept) !== tool)
        return null;
    if (statuses.size === 1) input.status = statuses.values().next().value;
    return {tool, input, referenced};
}

function safeRepeatInput(tool, value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return false;
    return Object.entries(value).every(([key, term]) =>
        key === 'status' && [...(statusByTool.get(tool)?.values() ?? [])].includes(term));
}

/** Extend a validated skill grounder with a per-conversation read-only projection. */
export function createDialogueGrounder({ground, historySelection}) {
    let prior;
    function groundDialogue(source, {syntax, turn} = {}) {
        if (historySelection && isHistorySelectionRequest(source, syntax) && checkSemanticGoal(source).ok) {
            const selection = historySelection.previous(turn);
            if (!selection) return {
                status: 'needs_input', reason: 'missing-history-selection',
                message: 'Which archived turns should I summarize?',
            };
            const validated = ground(cognitiveRequest(summarizeSelectionTool, {receipt: selection.receipt}));
            return validated.status === 'grounded' && validated.tool === summarizeSelectionTool
                ? {...validated, skill: 'dialogue-history-selection', evidence: {source: selection.source}}
                : {status: 'unmatched', reason: 'history-selection-tool-unavailable'};
        }
        const initial = ground(source);
        if (initial.status === 'grounded' && !tools.has(initial.tool))
            return initial;
        if (!['unmatched', 'grounded'].includes(initial.status))
            return initial;
        const checked = checkSemanticGoal(source);
        if (!checked.ok) return initial;
        const scopeEvidence=localScopeWitnesses(syntax);
        const projected = assessGoal(checked.wires, prior, scopeEvidence);
        const tool = initial.status === 'grounded' ? initial.tool : projected?.tool;
        if (!tool) {
            return projected?.referenced
                ? {status: 'ambiguous', reason: 'missing-dialogue-antecedent', message: 'Which records should I show?'}
                : initial;
        }
        const evidence = syntaxEvidence(syntax, tool, scopeEvidence, projected);
        if (!evidence.safe)
            return {status: 'unmatched', reason: 'unsupported-dialogue-scope'};
        if (evidence.referential && prior?.tool !== tool)
            return {status: 'ambiguous', reason: 'missing-dialogue-antecedent', message: 'Which records should I show?'};
        const referenced = projected?.referenced || evidence.referential;
        if (initial.status === 'grounded' && !referenced)
            return initial;
        if (!projected?.tool) return initial;
        const input = evidence.referential ? {...prior.input, ...projected.input} : projected.input;
        const requestText = cognitiveRequest(projected.tool, input);
        const validated = ground(requestText);
        return validated.status === 'grounded' && validated.tool === projected.tool
            ? {...validated, skill: 'dialogue-read', projection: referenced ? 'continued-query' : 'local-record-query'}
            : initial;
    }
    function observe(event = {}) {
        historySelection?.observe(event);
        const {plan, response} = event;
        const tool = plan?.tool;
        const input = response?.observation?.input;
        prior = response?.status === 'solved' && tools.has(tool) && safeRepeatInput(tool, input)
            ? {tool, input: {...input}}
            : undefined;
    }
    return {ground: groundDialogue, observe};
}
