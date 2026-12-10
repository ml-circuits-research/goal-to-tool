import { checkSemanticGoal } from '../../lib/semantic-goal.mjs';
import { parseSop } from '../../lib/sop.mjs';
import { emitSemantic } from '../../lib/values.mjs';
import { readZipFiles } from '../../knowledge/zip-files.mjs';

const kinds = ['semantic-goal.query', 'semantic-goal.task'];
const outOfDomain = 'unmatched';

export function readSkillFeatures(source) {
    if (typeof source !== 'string' || source.length > 16384) return null;
    const checked = checkSemanticGoal(source);
    if (!checked.ok || checked.wires.length > 32) return null;
    const { wires } = parseSop(source);
    const root = wires[0];
    if (!kinds.includes(root.type)) return null;
    const signals = new Set(['kind=' + root.type]);
    const byId = new Map(wires.map(wire => [wire.id.$ref, wire]));
    const tokens = value => typeof value === 'string' ? value.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean) : [];
    for (const [role, raw] of Object.entries(root)) {
        if (['id', 'type', 'inferred'].includes(role)) continue;
        signals.add('role=' + role);
        for (const item of Array.isArray(raw) ? raw : [raw]) {
            const linked = byId.get(item?.$ref);
            for (const token of tokens(linked?.concept ?? item)) signals.add(role + '=' + token);
            for (const key of ['property', 'name', 'quantity', 'location', 'possessor']) {
                const value = linked?.[key];
                for (const field of Array.isArray(value) ? value : [value])
                    for (const token of tokens(field)) signals.add(role + '.' + key + '=' + token);
            }
        }
    }
    return { signals, root, wires };
}

export function rankSkillLabels(source, model) {
    const input = readSkillFeatures(source);
    if (!input) return [];
    const { signals } = input;
    const scored = model.labels.map(label => {
        let score = label.bias;
        for (const feature of signals) score += label.weights.get(feature) ?? 0;
        return { label: label.tool, score };
    }).sort((left, right) => right.score - left.score || left.label.localeCompare(right.label));
    const normalizer = scored.reduce((sum, row) => sum + Math.exp(row.score - scored[0].score), 0);
    return scored.map(row => ({ label: row.label, confidence: Math.exp(row.score - scored[0].score) / normalizer }));
}

export function loadSkillSelectionModel(source) {
    const { wires } = parseSop(source);
    const metadata = wires.filter(row => row.type === 'skill-selection.model');
    if (metadata.length !== 1 || metadata[0].version !== 1) throw new TypeError('Unsupported skill selection model');
    const { cutoff, margin, enabled } = metadata[0];
    if (![cutoff, margin].every(value => Number.isFinite(value) && value >= 0 && value <= 1) || typeof enabled !== 'boolean')
        throw new TypeError('Invalid skill selection gates');
    const labels = new Map();
    for (const row of wires.filter(wire => wire.type === 'skill-selection.label')) {
        if (typeof row.tool !== 'string' || !Number.isFinite(row.bias) || labels.has(row.tool) ||
            (row.tool === outOfDomain ? row.action !== undefined : typeof row.action !== 'string' || typeof row.prompt !== 'string'))
            throw new TypeError('Invalid skill selection label');
        labels.set(row.tool, { tool: row.tool, action: row.action, prompt: row.prompt, bias: row.bias, weights: new Map() });
    }
    for (const row of wires.filter(wire => wire.type === 'skill-selection.weight')) {
        const label = labels.get(row.tool);
        if (!label || typeof row.feature !== 'string' || !Number.isFinite(row.weight) || label.weights.has(row.feature))
            throw new TypeError('Invalid skill selection weight');
        label.weights.set(row.feature, row.weight);
    }
    if (!labels.has(outOfDomain) || labels.size < 2 ||
        wires.some(row => !['skill-selection.model', 'skill-selection.label', 'skill-selection.weight'].includes(row.type)))
        throw new TypeError('Incomplete skill selection model');
    return { cutoff, margin, enabled, labels: [...labels.values()] };
}

export async function loadSkillSelectionZip(bytes) {
    const files = await readZipFiles(bytes, { maxFiles: 8, maxBytes: 1024 * 1024 });
    const model = files.get('model.sop');
    if (!model) throw new TypeError('Missing selection model');
    return loadSkillSelectionModel(model);
}

/** An optional clarification source. A model result cannot invoke a tool. */
export function createSkillSuggester({ model, ground }) {
    if (!model?.labels?.length || typeof ground !== 'function') throw new TypeError('A selection model and symbolic grounder are required');
    const pending = new WeakMap();
    function propose(source, gates = model) {
        if (ground(source).status !== 'unmatched') return null;
        const input = readSkillFeatures(source);
        if (!input || input.root.given || input.root.depends || input.root.polarity ||
            (input.root.agent !== undefined && input.root.agent !== 'assistant')) return null;
        const ranked = rankSkillLabels(source, model);
        const [first, second] = ranked;
        if (!first || first.label === outOfDomain || first.confidence < gates.cutoff ||
            first.confidence - (second?.confidence ?? 0) < gates.margin) return null;
        const label = model.labels.find(item => item.tool === first.label);
        const [root, ...children] = input.wires;
        const revised = emitSemantic([{ ...root, concept: label.action }, ...children], { sourceText: source });
        const plan = ground(revised);
        return plan.tool === label.tool && ['grounded', 'needs_input'].includes(plan.status) ?
            { plan, revised, label, confidence: first.confidence } : null;
    }
    return {
        suggest(source) {
            if (!model.enabled) return { status: 'unmatched' };
            const candidate = propose(source);
            if (!candidate) return { status: 'unmatched' };
            const result = Object.freeze({
                status: 'needs_confirmation',
                tool: candidate.label.tool,
                message: candidate.label.prompt,
                missing: Object.freeze([...(candidate.plan.missing ?? [])]),
            });
            pending.set(result, candidate);
            return result;
        },
        confirm(suggestion) {
            const candidate = pending.get(suggestion);
            if (!candidate) return { status: 'unmatched' };
            pending.delete(suggestion);
            const plan = ground(candidate.revised);
            return plan.tool === candidate.label.tool ? plan : { status: 'unmatched' };
        },
        // Offline calibration may inspect whether the symbolic check admits a
        // candidate independently of deployment thresholds.
        evaluate(source, gates) {
            const candidate = propose(source, gates);
            return candidate ? { label: candidate.label.tool, confidence: candidate.confidence } : null;
        },
    };
}
