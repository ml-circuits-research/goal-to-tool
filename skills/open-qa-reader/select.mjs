import {readFile} from 'node:fs/promises';

const inputs = process.argv.slice(2);
if (!inputs.length || inputs.length % 3) {
    throw Error('Usage: node select.mjs <variant> <calibration retrieval.json> <calibration controlled.json> [...]');
}
const entries = [];
for (let at = 0; at < inputs.length; at += 3) {
    const [variant, retrPath, ctrlPath] = inputs.slice(at, at + 3);
    const [retr, ctrl] = await Promise.all([retrPath, ctrlPath].map(async path => JSON.parse(await readFile(path, 'utf8'))));
    if (retr.mode !== 'calibration' || ctrl.mode !== 'calibration' || retr.strategy !== 'retrieval' || ctrl.strategy !== 'controlled') {
        throw Error('Both files must be calibration results from different scenarios');
    }
    for (const a of retr.stats) {
        const b = ctrl.stats.find(row => row.threshold === a.threshold);
        if (!b) throw Error('Calibration threshold grid mismatch');
        entries.push({variant, threshold: a.threshold, objective: a.objective + b.objective,
            exact: a.exact + b.exact, wrong: a.wrong + b.wrong, nullAccepted: a.nullAccepted + b.nullAccepted,
            retrieval: a, controlled: b});
    }
}
entries.sort((a, b) => b.objective - a.objective || a.nullAccepted - b.nullAccepted || b.threshold - a.threshold ||
    a.variant.localeCompare(b.variant));
console.log(JSON.stringify({chosen: entries[0], alternatives: entries}, null, 2));
