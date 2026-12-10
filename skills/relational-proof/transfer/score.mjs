import {readFile, writeFile} from 'node:fs/promises';

const [panelFile, split, predictionFile, outputFile] = process.argv.slice(2);
if (!outputFile || !['development', 'confirmation'].includes(split)) {
    throw Error('Usage: score.mjs PANELS.json development|confirmation PREDICTIONS.json SCORES.json');
}

const panels = JSON.parse(await readFile(panelFile, 'utf8'));
const expected = new Map(panels[split].map(row => [row.id, row]));
const predictions = JSON.parse(await readFile(predictionFile, 'utf8'));

function normalizedValue(value) {
    return String(value).normalize('NFKC').toLowerCase()
        .replace(/[^\p{L}\p{N}.+-]+/gu, ' ')
        .replace(/\.(?!\d)/gu, ' ')
        .replace(/\s+/gu, ' ').trim();
}

function containsValue(answer, value) {
    const target = normalizedValue(value);
    return target.length > 0 && (' ' + normalizedValue(answer) + ' ').includes(' ' + target + ' ');
}

function cites(reply, assertion) {
    return reply.sources?.some(url => url?.endsWith(assertion.citation)) ?? false;
}

const tally = {};
const rows = [];
const seen = new Set();
for (const {id, outputs} of predictions) {
    const reference = expected.get(id);
    if (!reference || seen.has(id) || outputs.length !== reference.turns.length || outputs.some(turn => turn.failed)) {
        throw Error('Unexpected result for ' + id);
    }
    seen.add(id);
    const final = outputs.at(-1);
    const includesValue = containsValue(final.answer, reference.terminal.value);
    const citedValue = includesValue && cites(final, reference.terminal);
    const intermediateCited = outputs.some(turn => cites(turn, reference.intermediate));
    const counts = tally[reference.frame] ??= {n: 0, value: 0, citedValue: 0, both: 0, technicalErrors: 0};
    counts.n++;
    counts.value += Number(includesValue);
    counts.citedValue += Number(citedValue);
    counts.both += Number(citedValue && intermediateCited);
    rows.push({id, frame: reference.frame, includesValue, citedValue, intermediateCited,
        firstSupported: containsValue(outputs[0].answer, reference.intermediate.value) && cites(outputs[0], reference.intermediate)});
}
if (seen.size !== expected.size) throw Error('Incomplete evaluation');
console.log(JSON.stringify(tally));
await writeFile(outputFile, JSON.stringify({tally, rows}), {flag: 'wx'});
