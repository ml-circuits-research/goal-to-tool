import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {normalizeQuestion} from '../qa-retrieval/index.mjs';
import {readRecords} from './archive.mjs';
import {createQuestionEquivalence} from './index.mjs';
import {describe, features, makeCandidateIndex, probability} from './ranking.mjs';

const [archivePath, ...options] = process.argv.slice(2);
if (!archivePath) throw Error('Usage: node train.mjs <qa-questions.zip> [--write]');
const records = await readRecords(await readFile(archivePath));
const index = makeCandidateIndex(records);

function family(question) {
    const person = /^who (wrote|directed|created|invented|composed|founded|produced|made) (.+)$/u.exec(question);
    if (person) return {kind: 'person', verb: person[1], entity: person[2]};
    const year = /^when (did|was|were) (.+)$/u.exec(question);
    if (year) return {kind: 'year', aux: year[1], entity: year[2]};
    const fact = /^what is the (name|capital|population|currency) of (.+)$/u.exec(question);
    if (fact) return {kind: 'fact', role: fact[1], entity: fact[2]};
    return null;
}

function examples(text, frame, split) {
    const {kind, verb, entity, aux, role} = frame;
    const participles = {wrote: 'written', made: 'made'};
    const active = split === 2 ?
        kind === 'person' ? 'which person ' + verb + ' ' + entity :
        kind === 'year' ? 'in which year ' + aux + ' ' + entity :
        'could you tell me what is the ' + role + ' of ' + entity :
        kind === 'person' ? 'what person ' + verb + ' ' + entity :
        kind === 'year' ? 'in what year ' + aux + ' ' + entity :
        'please tell me ' + text;
    const passive = kind === 'person' ? 'who was ' + entity + ' ' + (participles[verb] ?? verb) + ' by' :
        kind === 'year' ? 'what is the date for ' + aux + ' ' + entity :
        'what is ' + entity + "'s " + role;
    const changeRole = kind === 'person' ? text.replace(verb, verb === 'wrote' ? 'directed' : 'wrote') :
        kind === 'year' ? text.replace(/^when/u, 'where') : text.replace(role, role === 'capital' ? 'population' : 'capital');
    const exclusions = split === 2 ? [text + ' after 1990', text + ' except in Europe', text + ' or Canada',
        text.replace(entity, entity.replace(/\S+$/u, 'Mexico')), changeRole,
        text.replace(' ' + entity, ' not ' + entity)] :
        [text + ' in 2011', text + ' before 1999', text + ' and California', text + ' for children',
            text.replace(entity, entity.replace(/\S+$/u, 'France')), changeRole];
    return [{query: active, category: 'positive'}, ...(split === 2 && kind !== 'year' ? [{query: passive, category: 'positive-free'}] : []), ...exclusions.filter(text2 => text2 !== text)
        .map((query, i) => ({query, category: 'negative-' + i}))];
}

const bySplit = [[], [], []], seen = new Set();
for (const [id, row] of records.entries()) {
    const text = normalizeQuestion(row.question), frame = family(text);
    if (!frame || !/^[a-z0-9][a-z0-9 -]{4,75}$/u.test(frame.entity) ||
        /\b(?:not|or|and|before|after|except|current|latest|first|last|who|what|when|where|which)\b/u.test(frame.entity) ||
        seen.has(text)) continue;
    seen.add(text);
    const hash = createHash('sha256').update('question-equivalence/v1/' + frame.entity).digest('hex');
    bySplit[parseInt(hash[0], 16) % 3].push({id, hash, text, frame});
}
const sizes = [180, 120, 120];
const cases = bySplit.map((rows, split) => rows.sort((a, b) => a.hash.localeCompare(b.hash)).slice(0, sizes[split])
    .flatMap(({id, text, frame}) => examples(text, frame, split).map(row => ({id, ...row}))));

const samples = [];
for (const row of cases[0]) {
    const query = describe(row.query);
    const positive = row.category === 'positive';
    samples.push({values: features(query, index.forms[row.id], index.weights), label: Number(positive)});
    if (positive) {
        const alternatives = index.fetch(query, 6).filter(({id}) => id !== row.id &&
            normalizeQuestion(records[id].question) !== normalizeQuestion(records[row.id].question) &&
            !records[id].answer.some(answer => records[row.id].answer.includes(answer)));
        for (const {id} of alternatives) samples.push({values: features(query, index.forms[id], index.weights), label: 0});
    }
}
const coefficients = Array(samples[0].values.length).fill(0);
for (let epoch = 0; epoch < 1200; epoch++) {
    const delta = coefficients.map(() => 0);
    for (const {values, label} of samples) {
        const error = (label - probability(values, coefficients)) * (label ? 4 : 1);
        for (const [i, feature] of values.entries()) delta[i] += error * feature;
    }
    for (const i of delta.keys()) coefficients[i] += 0.4 * (delta[i] / samples.length - 0.0008 * coefficients[i]);
}
for (const i of coefficients.keys()) coefficients[i] = Number(coefficients[i].toFixed(9));
const ranker = createQuestionEquivalence(records, {coefficients, minimumScore: 0});
const digest = rows => rows.map(row => {
    const ranked = ranker.rank(row.query);
    return {...row, ranked};
});
function score(rows, threshold) {
    const summary = {
        threshold, positives: 0, negatives: 0, originRetrieved: 0, correct: 0,
        wrongPositive: 0, falseAccept: 0, abstentions: 0, ambiguous: 0,
        freePositive: 0, freeCorrect: 0, lexicalOriginAtOne: 0
    };
    for (const row of rows) {
        const positive = row.category.startsWith('positive');
        const free = row.category === 'positive-free';
        if (free) summary.freePositive++;
        if (positive && [...row.ranked].sort((a, b) => b.lexical - a.lexical || a.id - b.id)[0]?.id === row.id) summary.lexicalOriginAtOne++;
        summary[positive ? 'positives' : 'negatives']++;
        if (positive && row.ranked.some(item => item.id === row.id)) summary.originRetrieved++;
        const decision = ranker.decide(row.ranked, threshold);
        if (decision.status !== 'equivalent') {
            if (decision.status === 'ambiguous') summary.ambiguous++;
            summary.abstentions++;
            continue;
        }
        if (!positive) summary.falseAccept++;
        else if (decision.candidates.some(candidate => candidate.recordId === 'nq-open-train:' + (row.id + 1))) {
            summary.correct++;
            if (free) summary.freeCorrect++;
        } else summary.wrongPositive++;
    }
    return summary;
}
const calibration = digest(cases[1]);
const thresholds = [0, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.97, 0.99, 1];
const scores = thresholds.map(value => score(calibration, value));
const objective = row => row.correct - 5 * row.falseAccept - 5 * row.wrongPositive;
const chosen = [...scores].sort((a, b) => objective(b) - objective(a) || b.threshold - a.threshold)[0];
const holdout = digest(cases[2]);
console.log(JSON.stringify({pairs: samples.length, coefficients, calibration: scores, chosen, heldOut: score(holdout, chosen.threshold),
    guardOnly: score(holdout, 0)}, null, 2));
if (options.includes('--write')) await writeFile(new URL('./model.mjs', import.meta.url),
    '// Generated by train.mjs.\nexport const coefficients = ' + JSON.stringify(coefficients) +
    ';\nexport const minimumScore = ' + chosen.threshold + ';\n');
