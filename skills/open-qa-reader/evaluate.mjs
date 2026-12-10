import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [input, mode, bundle, assets, strategy, frozenThreshold, expectedCount] = process.argv.slice(2);
const modes = new Set(['calibration', 'held-out']);
const strategies = new Set(['retrieval', 'controlled']);
if (!input || !modes.has(mode) || !bundle || !assets || !strategies.has(strategy)) {
    throw Error('Usage: node evaluate.mjs <evaluation.jsonl> <calibration|held-out> <reader.mjs> <asset ZIP> <retrieval|controlled> [threshold] [expected count]');
}
const calibrating = mode === 'calibration';
const threshold = frozenThreshold === undefined ? 10 : Number(frozenThreshold);
if (!Number.isFinite(threshold)) throw Error('Invalid reader threshold');
const allRows = (await readFile(input, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
const rows = allRows.filter(row => row.split === mode);
const countExpected = expectedCount === undefined ? 96 : Number(expectedCount);
if (rows.length !== countExpected) throw Error('Unexpected question count for the selected panel');

const thresholds = calibrating ? [-4, -2, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18] : [threshold];
const statistics = thresholds.map(threshold => ({
    threshold, positive: 0, exact: 0, wrong: 0, positiveAbstained: 0, noAlias: 0,
    nullAccepted: 0, annotatedNullAccepted: 0, unsupportedRetrievedAccepted: 0, nullAbstained: 0
}));
const normalize = text => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
const fold = value => value.normalize('NFC').toLowerCase();
const heldOutRows = allRows.filter(row => row.split === 'held-out');
const protectedText = new Set(heldOutRows.flatMap(row => [row.annotated, ...row.ranked]).map(p => normalize(p.text)));
const protectedTitles = new Set(heldOutRows.flatMap(row => [
    new URL(row.annotated.url).searchParams.get('title'), ...row.ranked.map(p => p.title)
]).map(normalize));
let discardedCalibrationOverlaps = 0;

// Same gate as the shared reader. The audit bundle observes the original ranked
// spans from a single inference run, so each threshold sees identical logits.
function auditedAnswer(ranked, threshold) {
    const best = ranked[0];
    if (!best || best.margin < threshold) return null;
    const conflict = ranked.some(other => other.passage.id !== best.passage.id && fold(other.text) !== fold(best.text) &&
        other.margin >= threshold && best.margin - other.margin < 2);
    return conflict ? null : best.text;
}

function count(summary, supported, annotatedNull, alias, answer) {
    if (supported) {
        summary.positive++;
        if (answer === null) summary.positiveAbstained++;
        else if (normalize(answer) === alias) summary.exact++;
        else summary.wrong++;
    } else {
        summary.noAlias++;
        if (answer === null) summary.nullAbstained++;
        else {
            summary.nullAccepted++;
            summary[annotatedNull ? 'annotatedNullAccepted' : 'unsupportedRetrievedAccepted']++;
        }
    }
}

function candidates(row) {
    const items = calibrating ? row.ranked.filter(passage =>
        !protectedText.has(normalize(passage.text)) && !protectedTitles.has(normalize(passage.title))) : row.ranked.slice();
    discardedCalibrationOverlaps += row.ranked.length - items.length;
    if (strategy === 'controlled') {
        const position = createHash('sha256').update('candidate-position/' + row.id).digest()[0] % (items.length + 1);
        items.splice(position, 0, row.annotated);
    }
    return items;
}

const {openPassageQA} = await import(pathToFileURL(resolve(bundle)).href);
let ranked = null;
const reader = await openPassageQA({assets: await readFile(assets), minimumMargin: calibrating ? 10 : threshold,
    ...(calibrating && {observe: values => { ranked = values; }})});
const times = [];
try {
    for (const [i, row] of rows.entries()) {
        const passages = candidates(row);
        const alias = row.answer === null ? null : normalize(row.answer);
        const supported = Boolean(alias && passages.some(passage => (' ' + normalize(passage.text) + ' ').includes(' ' + alias + ' ')));
        const started = performance.now();
        ranked = null;
        const actual = passages.length ? await reader.answer({question: row.question, passages}) : null;
        const actualText = actual?.status === 'answered' ? actual.answer : null;
        times.push(performance.now() - started);
        if (calibrating && actual && ['answered', 'low-margin', 'conflicting-passages'].some(value =>
            value === actual.status || value === actual.reason) && ranked === null) {
            throw Error('Expected the local audit-enabled reader bundle');
        }
        if (calibrating && ranked && auditedAnswer(ranked, 10) !== actualText) {
            throw Error('Reader calibration gate diverges from real reader output');
        }
        for (const stats of statistics) {
            const answer = calibrating ? auditedAnswer(ranked ?? [], stats.threshold) : actualText;
            count(stats, supported, row.answer === null, alias, answer);
        }
        if ((i + 1) % 24 === 0) console.error(`Completed ${i + 1}/${rows.length} ${mode} ${strategy}`);
    }
} finally {
    await reader.close();
}
const objective = row => row.exact - 2 * row.wrong - 3 * row.nullAccepted;
times.sort((a, b) => a - b);
console.log(JSON.stringify({mode, strategy, stats: statistics.map(row => ({...row, objective: objective(row)})),
    medianMs: times[Math.floor(times.length / 2)], count: rows.length, discardedCalibrationOverlaps}, null, 2));
