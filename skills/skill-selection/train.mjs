import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { parseSop, serializeCircuit } from '../../lib/sop.mjs';
import { emitSemantic } from '../../lib/values.mjs';
import { conversationToolDefinitions } from '../../tools/conversation-tools.mjs';
import { createSkillGrounder } from '../../tools/skill-grounder.mjs';
import { createSkillSuggester, loadSkillSelectionModel, readSkillFeatures } from './index.mjs';

const artifact = name => new URL(name, import.meta.url);
const read = name => readFile(artifact(name), 'utf8');
const partition = parseSop(await read('examples.sop')).wires;
const labels = new Map([
    ['memory.list-facts', ['list', 'Did you mean to list confirmed facts in this chat?']],
    ['question.list', ['list', 'Did you mean to list the workspace questions shown in the reading?']],
    ['task.list', ['list', 'Did you mean to list the recorded tasks in this chat?']],
    ['history.list-turns', ['list', 'Did you mean to list archived conversation turns?']],
    ['history.summarize', ['summarize', 'Did you mean to summarize the statuses of the archived turns?']],
    ['knowledge.list-capabilities', ['list', 'Did you mean to list the capabilities registered in this tool catalog?']],
    ['unmatched', []],
]);
const names = [...labels.keys()];
const train = partition.filter(row => row.split === 'train').flatMap(row => {
    const input = readSkillFeatures(row.sop);
    return input ? [{ features: input.signals, label: row.label }] : [];
});
const features = [...new Set(train.flatMap(row => [...row.features]))].sort();
const indices = new Map(features.map((feature, index) => [feature, index + 1]));
const matrix = names.map(() => new Float64Array(features.length + 1));
const learningRate = .18;
for (let iteration = 0; iteration < 300; iteration++) {
    const gradient = matrix.map(row => row.map(weight => weight * .025));
    for (const example of train) {
        const columns = [0, ...[...example.features].map(feature => indices.get(feature))];
        const logits = matrix.map(row => columns.reduce((sum, index) => sum + row[index], 0));
        const offset = Math.max(...logits);
        const denominator = logits.reduce((sum, logit) => sum + Math.exp(logit - offset), 0);
        for (const [index, label] of names.entries()) {
            const error = Math.exp(logits[index] - offset) / denominator - Number(label === example.label);
            for (const column of columns) gradient[index][column] += error / train.length;
        }
    }
    for (const [index, row] of matrix.entries())
        for (let column = 0; column < row.length; column++) row[column] -= learningRate * gradient[index][column];
}

const ref = id => ({ $ref: id });
const weights = [];
const outputLabels = names.map((tool, index) => {
    const [action, prompt] = labels.get(tool);
    for (const [column, feature] of features.entries())
        weights.push({ id: ref('weight_' + weights.length), type: 'skill-selection.weight',
            tool, feature, weight: matrix[index][column + 1] });
    return { id: ref('label_' + index), type: 'skill-selection.label', tool, bias: matrix[index][0],
        ...(action ? { action, prompt, description: conversationToolDefinitions.find(definition => definition.name === tool).description } : {}) };
});
function modelText(cutoff, margin, enabled) {
    return serializeCircuit([{ id: ref('selection'), type: 'skill-selection.model', version: 1, cutoff, margin, enabled },
        ...outputLabels, ...weights]);
}

const ground = createSkillGrounder({ definitions: conversationToolDefinitions,
    catalogText: await read('../../catalog/default/skills.sop') + await read('../../knowledge/capability-skills.sop') });
const draft = loadSkillSelectionModel(modelText(0, 0, true));
const suggester = createSkillSuggester({ model: draft, ground });

function testPartitions(rows, classify) {
    let labeled = 0, abstentions = 0, correct = 0, wrong = 0, falsePrompts = 0, base = 0, unobserved = 0;
    for (const row of rows) {
        if (!row.sop) unobserved++;
        const exact = row.sop ? ground(row.sop) : { status: 'invalid_input' };
        if (row.label !== 'unmatched' && exact.tool === row.label && exact.status === 'grounded') base++;
        if (exact.status !== 'unmatched' && exact.status !== 'invalid_input') continue;
        if (row.label === 'unmatched') abstentions++;
        else labeled++;
        const guess = classify(row.sop);
        if (!guess) continue;
        if (guess === row.label) correct++;
        else if (row.label === 'unmatched') falsePrompts++;
        else wrong++;
    }
    return { rows: rows.length, base, labeled, correct, wrong, abstentions, falsePrompts, unobserved };
}

function symbolicOnly(source) {
    if (ground(source).status !== 'unmatched') return null;
    const input = readSkillFeatures(source);
    if (!input || input.root.polarity || input.root.given || input.root.depends) return null;
    const [root, ...children] = input.wires;
    const matched = [];
    for (const [tool, [action]] of labels) {
        if (!action) continue;
        const plan = ground(emitSemantic([{ ...root, concept: action }, ...children], { sourceText: source }));
        if (plan.tool === tool && plan.status === 'grounded') matched.push(tool);
    }
    return matched.length === 1 ? matched[0] : null;
}

const validation = partition.filter(row => row.split === 'validation');
const test = partition.filter(row => row.split === 'test');
const grid = [];
for (const cutoff of [.2, .3, .4, .5, .6, .7, .8, .9])
    for (const margin of [.05, .1, .15, .2, .3, .4]) {
        const metrics = testPartitions(validation, sop => suggester.evaluate(sop, { cutoff, margin })?.label);
        if (metrics.wrong + metrics.falsePrompts === 0) grid.push({ cutoff, margin, metrics });
    }
grid.sort((left, right) => right.metrics.correct - left.metrics.correct || right.cutoff - left.cutoff || right.margin - left.margin);
const chosen = grid[0] ?? { cutoff: 1, margin: 1, metrics: testPartitions(validation, () => null) };
const gated = sop => suggester.evaluate(sop, chosen)?.label;
const metrics = [
    { split: 'validation', method: 'symbolic-only', ...testPartitions(validation, symbolicOnly) },
    { split: 'validation', method: 'learned-gated', ...chosen.metrics },
    { split: 'test', method: 'symbolic-only', ...testPartitions(test, symbolicOnly) },
    { split: 'test', method: 'learned-gated', ...testPartitions(test, gated) },
];
const learnedTest = metrics[3];
const enabled = chosen.metrics.correct >= 3 && learnedTest.correct >= 3 &&
    learnedTest.wrong + learnedTest.falsePrompts === 0 && learnedTest.correct > metrics[2].correct;

const corpusSha = createHash('sha256').update(await read('examples.sop')).digest('hex');
const report = serializeCircuit([
    { id: ref('decision'), type: 'skill-selection.decision', train: train.length, bytes: (await read('examples.sop')).length,
        digest: corpusSha, cutoff: chosen.cutoff, margin: chosen.margin, enabled,
        reason: enabled ? 'Learned proposals improved coverage under the held-out gates.'
            : 'Learned proposals did not meet the held-out coverage and abstention requirements.' },
    ...metrics.map((row, index) => ({ id: ref('result_' + index), type: 'skill-selection.metric', ...row })),
    ...test.map((row, index) => ({
        id: ref('outcome_' + index), type: 'skill-selection.outcome', expected: row.label, example: row.id.$ref,
        actual: gated(row.sop) ?? 'abstained', symbolic: symbolicOnly(row.sop) ?? 'abstained',
    })),
]);
await writeFile(artifact('model.sop'), modelText(chosen.cutoff, chosen.margin, enabled));
await writeFile(artifact('evaluation.sop'), report);
console.log(report);
