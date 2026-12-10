import {parseSop} from './sop.mjs';
import {matchRecord} from './terms.mjs';

const maxRows = 8, maxCell = 240, maxReply = 4096;
const scalar = value => typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);
const own = (value, key) => value && Object.hasOwn(value, key) ? value[key] : undefined;
function boundedText(value, limit) {
    const text = String(value).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/gu, ' ');
    if (text.length <= limit) return text;
    const end = /[\uD800-\uDBFF]/u.test(text[limit - 1]) ? limit - 1 : limit;
    return text.slice(0, end) + '…';
}

/** Read only new scalar values already selected by the executive's supported root wants. */
export function presentGoalEvidence({catalog, requestText, result}) {
    if (result?.status !== 'solved' || !result.history?.length) return '';
    const root = parseSop(requestText).wires[0];
    const objective = result.assessments?.at(-1)?.objective;
    if (!root || !objective?.ready || !Array.isArray(objective.trace)) return '';
    const records = new Map(result.history.map(record => [record.id, record]));
    const lines = new Set();
    for (const want of objective.trace) {
        if (want.kind !== 'want' || want.parent !== root.id.$ref || want.state !== 'supported' || want.support?.length !== 1) continue;
        const field = catalog.queryBindings.get(want.concept);
        const item = records.get(want.support[0]);
        if (!field || !want.pattern || Object.hasOwn(want.pattern, field) || !item?.active ||
            !matchRecord(want.pattern, item.fact, new Map())) continue;
        const value = own(item.fact, field);
        if (!scalar(value)) continue;
        lines.add(boundedText(value, maxReply));
    }
    return boundedText([...lines].join('\n'), maxReply);
}

/** Expose a bounded subset explicitly declared public by the read tool's definition. */
export function presentReceiptRows(observation, definition) {
    const spec = definition?.presentation;
    if (!spec || !['read', 'pure'].includes(definition.kind) ||
        observation.status !== 'ok' || observation.complete !== true || observation.usable !== true ||
        !['observed', 'entailed', 'summary'].includes(observation.epistemic)) return '';
    const rows = own(observation.value, spec.rows);
    if (!Array.isArray(rows) || !rows.length || !Array.isArray(spec.fields) ||
        spec.fields.length < 1 || spec.fields.length > 6) return '';
    const shown = [];
    for (const row of rows.slice(0, maxRows)) {
        const cells = [];
        for (const {name, label} of spec.fields) {
            const value = own(row, name);
            if (scalar(value)) cells.push((label ? label + ': ' : '') + boundedText(value, maxCell));
        }
        if (cells.length) shown.push('- ' + cells.join(' · '));
    }
    if (!shown.length) return '';
    if (shown.length < rows.length) shown.push('Shown: ' + shown.length + ' of ' + rows.length + ' returned records.');
    return boundedText(observation.summary + '\n' + shown.join('\n'), maxReply);
}
