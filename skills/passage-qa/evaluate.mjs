import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {openPassageQA} from './dist/passage-qa.mjs';

const [sourcePath, assetsPath = new URL('./dist/passage-qa-assets.zip', import.meta.url)] = process.argv.slice(2);
if (!sourcePath) throw Error('Usage: node evaluate.mjs <SQuAD2 dev-v2.0.json> [asset ZIP]');
const raw = await readFile(sourcePath);
const digest = data => createHash('sha256').update(data).digest('hex');
if (digest(raw) !== '80a5225e94905956a6446d296ca1093975c4d3b3260f1d6c8f68bc2ab77182d8') {
    throw Error('Expected the official SQuAD2 development file');
}
const cases = JSON.parse(raw).data.flatMap(article => article.paragraphs.flatMap(paragraph =>
    paragraph.qas.map(qa => ({...qa, context: paragraph.context, title: article.title, siblings: article.paragraphs,
        phase: parseInt(digest('miniqa/article/' + article.title)[0], 16) % 2}))));
const normalized = text => text.toLowerCase().replace(/[^\w\s]/gu, '').replace(/\b(a|an|the)\b/gu, ' ').replace(/\s+/gu, ' ').trim();
const selected = [0, 1].map(phase => [false, true].flatMap(impossible => cases.filter(item => item.phase === phase && item.is_impossible === impossible)
    .map(item => ({item, hash: digest('miniqa/q/' + item.id)})).sort((a, b) => a.hash.localeCompare(b.hash)).slice(0, 48).map(row => row.item)));
const terms = text => new Set(normalized(text).match(/\b\w{4,}\b/gu) ?? []);
function retrievedNegatives(rows) {
    return rows.filter(item => !item.is_impossible).flatMap(item => {
        const query = terms(item.question);
        const gold = item.answers.map(answer => normalized(answer.text)).filter(Boolean);
        const candidates = item.siblings.filter(({context}) => context !== item.context &&
            gold.every(alias => !` ${normalized(context)} `.includes(` ${alias} `)))
            .map(({context}) => {
                const words = terms(context);
                return {context, overlap: [...query].filter(word => words.has(word)).length / Math.sqrt(words.size || 1)};
            }).sort((a, b) => b.overlap - a.overlap);
        return candidates[0]?.overlap > 0 ? [{...item, context: candidates[0].context, retrievedNegative: true}] : [];
    });
}
const inputs = selected.map(rows => [...rows, ...retrievedNegatives(rows)]);
const open = performance.now();
const reader = await openPassageQA({assets: await readFile(assetsPath), minimumMargin: -40});
const openMs = performance.now() - open;
const run = async rows => {
    const results = [];
    for (const item of rows) {
        const start = performance.now(), answer = await reader.answer({question: item.question,
            passages: [{id: item.id, text: item.context, title: item.title, source: 'SQuAD2 development'}]});
        const correct = answer.status === 'answered' && item.answers.some(gold => normalized(gold.text) === normalized(answer.answer));
        results.push({margin: answer.margin ?? -Infinity, correct, impossible: item.is_impossible, retrievedNegative: item.retrievedNegative, ms: performance.now() - start});
    }
    return results;
};
let calibration, heldout;
try {
    await run(selected[0].slice(0, 4));
    calibration = await run(inputs[0]);
    heldout = await run(inputs[1]);
} finally { await reader.close(); }

function score(rows, threshold) {
    const count = {threshold, correctAnswer: 0, wrongAnswer: 0, unsupportedAnswer: 0, abstainedAnswerable: 0, correctAbstention: 0, retrievedFalseAccept: 0, retrievedAbstention: 0};
    for (const row of rows) {
        const key = row.retrievedNegative ? row.margin >= threshold ? 'retrievedFalseAccept' : 'retrievedAbstention' : row.margin >= threshold ?
            row.impossible ? 'unsupportedAnswer' : row.correct ? 'correctAnswer' : 'wrongAnswer' :
            row.impossible ? 'correctAbstention' : 'abstainedAnswerable';
        count[key]++;
    }
    return {...count, objective: count.correctAnswer - 3 * (count.unsupportedAnswer + count.retrievedFalseAccept) - 2 * count.wrongAnswer};
}
const candidates = [0, 2, 4, 6, 8, 9, 10, 11, 12, 14, 16].map(threshold => score(calibration, threshold));
const chosen = [...candidates].sort((a, b) => b.objective - a.objective || b.threshold - a.threshold)[0];
const times = heldout.map(row => row.ms).sort((a, b) => a - b);
console.log(JSON.stringify({modelLoadMs: Math.round(openMs), medianMs: times[Math.floor(times.length / 2)],
    p95Ms: times[Math.floor(times.length * 0.95)], calibration: candidates, chosen, heldout: score(heldout, chosen.threshold)}, null, 2));
