import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {loadQuestionIndex, normalizeQuestion} from './index.mjs';

const [path = new URL('./dist/qa-questions.zip', import.meta.url)] = process.argv.slice(2);
const index = await loadQuestionIndex(await readFile(path));
const training = gunzipSync(await readFile(new URL('./source/NQ-open.train.jsonl.gz', import.meta.url))).toString();
const questions = [...new Set(training.trimEnd().split('\n').map(line => normalizeQuestion(JSON.parse(line).question)))];
const hash = question => createHash('sha256').update('qa-scope-v1/' + question).digest('hex');
const ranked = questions.map(question => ({question, key: hash(question)})).sort((a, b) => a.key.localeCompare(b.key));
const titles = ranked.map(({question}) => /^who directed (.+)$/u.exec(question)?.[1]).filter(Boolean);
const questionCount = 40;
const probesFor = phase => {
    const pool = ranked.filter(({key}) => (parseInt(key[0], 16) % 2) === phase);
    const groups = {};
    function collect(name, transform, positive) {
        for (const {question, key} of pool) {
            const expected = index.lookup(question, {exactOnly: true});
            if (expected.status !== 'answered') continue;
            const text = transform(question, key);
            if (!text || normalizeQuestion(text) === question && name !== 'exact') continue;
            // Independently recorded exact questions may have their own answer.
            // They are not evidence of an unsafe paraphrase.
            if (name !== 'exact' && index.lookup(text, {exactOnly: true}).status === 'answered') continue;
            (groups[name] ??= []).push({question, text, expected: expected.answer, positive});
            if (groups[name].length === questionCount) break;
        }
    }
    collect('exact', question => question, true);
    collect('courtesy', question => 'could you tell me ' + question + '?', true);
    collect('author-alternation', question => {
        const match = /^who wrote ([\p{L}\p{N} -]+)$/u.exec(question);
        return match && 'who is the author of ' + match[1];
    }, true);
    collect('possessive-alternation', question => {
        const match = /^what is the (capital|name|title|population|currency) of ([\p{L}\p{N} -]+)$/u.exec(question);
        return match && 'what is ' + match[2] + "'s " + match[1];
    }, true);
    collect('year-alternation', question => {
        const match = /^what year ((?:did|was|were|is|are|had|has|have|will) .+)$/u.exec(question);
        return match && 'in what year ' + match[1];
    }, true);
    collect('related-paraphrase', question => {
        const match = /^who wrote ([\p{L}\p{N} -]+)$/u.exec(question);
        return match && 'which person wrote ' + match[1];
    }, true);
    collect('changed-entity', (question, key) => /^who wrote /u.test(question) &&
        'who wrote ' + titles[parseInt(key.slice(1, 7), 16) % titles.length], false);
    collect('changed-date', question => /\b(?:19|20)[0-9]{2}\b/u.test(question) &&
        question.replace(/\b(?:19|20)[0-9]{2}\b/u, year => String(Number(year) + 1)), false);
    collect('negated', question => /^who wrote /u.test(question) && question.replace('who wrote', 'who did not write'), false);
    collect('changed-relation', question => /^who wrote /u.test(question) && question.replace('who wrote', 'who published'), false);
    collect('added-qualifier', question => /^who wrote /u.test(question) && question + ' before 1990', false);
    collect('swapped-participants', question => {
        const match = /^(when did|why did) ([\p{L} -]+?) (beat|attack|invade|defeat) ([\p{L} -]+)$/u.exec(question);
        return match && [match[1], match[4], match[3], match[2]].join(' ');
    }, false);
    return groups;
};
function score(groups, threshold) {
    return Object.fromEntries(Object.entries(groups).map(([name, probes]) => {
        const count = {total: probes.length, autoCorrect: 0, autoIncorrect: 0, relatedCorrect: 0, relatedOther: 0};
        for (const probe of probes) {
            const reply = index.lookup(probe.text, {threshold});
            if (reply.status === 'answered') {
                count[probe.positive && probe.expected === reply.answer ? 'autoCorrect' : 'autoIncorrect']++;
            } else if (reply.status === 'related') {
                count[probe.positive && normalizeQuestion(reply.sourceQuestion) === probe.question ? 'relatedCorrect' : 'relatedOther']++;
            }
        }
        return [name, count];
    }));
}
const calibration = probesFor(0), heldout = probesFor(1);
const trials = [0.68, 0.72, 0.76, 0.8, 0.84].map(threshold => {
    const run = score(calibration, threshold);
    const relatedCorrect = run['related-paraphrase'].relatedCorrect;
    const relatedOther = Object.values(run).reduce((sum, group) => sum + group.relatedOther, 0);
    return {threshold, relatedCorrect, relatedOther, score: relatedCorrect - 0.25 * relatedOther};
});
const choice = [...trials].sort((a, b) => b.score - a.score || b.threshold - a.threshold)[0];
console.log(JSON.stringify({size: index.size, trials, choice, heldout: score(heldout, choice.threshold)}, null, 2));
