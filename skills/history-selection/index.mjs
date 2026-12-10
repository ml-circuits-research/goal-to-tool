import {parseSop} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {cognitiveResult} from '../../tools/default/catalog.mjs';
import {field, isRecord, result} from '../../tools/default/reasoning-common.mjs';

const listTool = 'history.list-turns';
export const summarizeSelectionTool = 'history.summarize-selection';
const maxRows = 50;
const boundedId = value => typeof value === 'string' && /^[\w.:-]{1,160}$/u.test(value);
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const nonnegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const observationFields = new Set([
    'concept', 'polarity', 'tool', 'input', 'status', 'complete', 'usable', 'epistemic', 'value', 'evidence', 'summary',
]);
const pagination = input => isRecord(input) && Object.entries(input).every(([key, value]) =>
    (key === 'limit' && positiveInteger(value) && value <= 1000) ||
    (key === 'offset' && nonnegativeInteger(value) && value <= 100000));

function checkedSelection({plan, response, turn, selectionEligible}) {
    const observation = response?.observation;
    const run = response?.result;
    const value = observation?.value;
    if (selectionEligible !== true || plan?.tool !== listTool || response?.status !== 'solved' ||
        observation?.tool !== listTool || observation.status !== 'ok' || observation.complete !== true ||
        observation.usable !== true || observation.epistemic !== 'observed' || observation.polarity !== 'positive' ||
        !isRecord(value) || !Array.isArray(value.rows) || value.rows.length > maxRows ||
        Object.keys(value).length !== 4 || !nonnegativeInteger(value.offset) || value.nextOffset !== -1 ||
        value.total !== value.offset + value.rows.length ||
        !Object.keys(observation).every(key => observationFields.has(key)) || observation.concept !== 'cognition-result' ||
        !Array.isArray(observation.evidence) || observation.evidence.length !== 0 ||
        typeof observation.summary !== 'string' || observation.summary.length > 256 || !pagination(observation.input) ||
        (observation.input.offset ?? 0) !== value.offset ||
        value.rows.length > (observation.input.limit ?? maxRows) ||
        !boundedId(run?.executionId) || run.calls?.length !== 1 || run.observations?.length !== 1 ||
        typeof run.traceText !== 'string' || run.traceText.length > 32768)
        return null;

    const rows = [];
    for (const row of value.rows) {
        if (!isRecord(row) || Object.keys(row).length !== 4 || !positiveInteger(row.turn) ||
            row.turn >= turn || (rows.length && row.turn <= rows.at(-1).turn) ||
            typeof row.status !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/u.test(row.status) ||
            typeof row.requested !== 'string' || row.requested.length > 256 ||
            typeof row.effective !== 'string' || row.effective.length > 256)
            return null;
        rows.push(Object.freeze({turn: row.turn, status: row.status}));
    }

    const [call] = run.calls;
    const [event] = run.observations;
    if (!boundedId(call?.operation) || call.tool !== listTool || call.handler !== listTool ||
        event?.operation !== call.operation || event.tool !== listTool ||
        !pagination(call.args?.input) || stableKey(call.args.input) !== stableKey(observation.input))
        return null;
    const accepted = parseSop(run.traceText).wires.some(wire =>
        wire.type === 'agent.event' && wire.kind === 'observed' && wire.operation === call.operation &&
        wire.tool === listTool && wire.outcome === 'ok');
    if (!accepted || stableKey(cognitiveResult(run, listTool)) !== stableKey(observation)) return null;

    return Object.freeze({
        rows: Object.freeze(rows),
        source: Object.freeze({tool: listTool, executionId: run.executionId, operation: call.operation, turn}),
    });
}

/** Keep one immutable, checked history selection in the current workbench session. */
export function createHistorySelection() {
    let activeTurn;
    let selection;

    function beginTurn(turn) {
        if (!positiveInteger(turn) || (activeTurn !== undefined && turn < activeTurn)) {
            selection = undefined;
            return;
        }
        activeTurn = turn;
        if (selection && selection.source.turn !== turn && selection.source.turn + 1 !== turn)
            selection = undefined;
    }

    function observe(event = {}) {
        selection = undefined;
        if (!positiveInteger(event.turn) || event.turn !== activeTurn) return;
        try {
            const candidate = checkedSelection(event);
            if (candidate) selection = Object.freeze({...candidate, receipt: globalThis.crypto.randomUUID()});
        } catch {
            // A malformed or unverified receipt cannot become an antecedent.
        }
    }

    function previous(turn) {
        return selection && turn === activeTurn && selection.source.turn + 1 === turn ? selection : null;
    }
    return {
        beginTurn,
        observe,
        previous,
        read: receipt => {
            const entry = previous(activeTurn);
            return entry?.receipt === receipt ? entry : null;
        },
    };
}

export const historySelectionTools = [{
    name: summarizeSelectionTool,
    family: 'conversation-history',
    kind: 'read',
    description: 'Summarize the exact selection returned by the immediately previous verified turn-list read.',
    semantics: 'Count recorded statuses in an immutable session-local selection. The source is the prior accepted history.list-turns observation.',
    limits: 'At most 50 selected rows. The receipt expires after the immediately following user turn.',
    inputFields: [field('receipt', 'string')],
    sample: {input: {receipt: 'no-active-selection'}, expectedStatus: 'not-found'},
    run(input, {historySelection} = {}) {
        const entry = isRecord(input) && Object.keys(input).length === 1 && typeof input.receipt === 'string' &&
            input.receipt.length === 36 && historySelection?.read(input.receipt);
        if (!entry)
            return result({}, 'There is no verified history selection for that request.', {
                status: 'not-found', epistemic: 'summary',
            });

        const statuses = new Map();
        const turnIds = [];
        for (const {turn, status} of entry.rows) {
            statuses.set(status, (statuses.get(status) ?? 0) + 1);
            turnIds.push(turn);
        }
        const statusCounts = Object.fromEntries(statuses);
        const counts = [...statuses].map(([status, count]) => count + ' ' + status);
        const summary = counts.length
            ? 'The previous selection contains ' + turnIds.length + ' turns: ' + counts.join(', ') + '.'
            : 'The previous selection contains 0 turns.';
        const provenance = {...entry.source, turnIds};
        return result({turns: turnIds.length, statusCounts, turnIds, source: entry.source}, summary, {
            epistemic: 'summary', evidence: [provenance],
        });
    },
}];
