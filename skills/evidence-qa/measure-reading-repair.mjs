// Single-worker paired diagnostic. Only the scorer sees gold answers.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {cognitiveResult} from '../../tools/default/catalog.mjs';
import {
  createReadingSource, evidenceTools, extractTool, groundPassageQuestion,
  recoverSuppliedPassageQuestion, searchTool
} from './index.mjs';
import {verifyTool} from './ground.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const [trainPath, demoPath = '../nlu-demo'] = process.argv.slice(2);
if (!trainPath) throw Error('Expected the official SQuAD 2.0 training file and optional nlu-demo path.');
const raw = await readFile(trainPath);
const trainSha256 = '68dcfbb971bd3e96d5b46c7177b16c1a4e7d4bdef19fb204502738552dede002';
if (sha(raw) !== trainSha256) throw Error('The input must be the pinned official train-v2.0.json.');
const rows = JSON.parse(raw).data
  .filter(article => sha('scoped-reading-repair/v1/article/' + article.title)[0] >= '8')
  .flatMap(article => article.paragraphs.flatMap(paragraph => paragraph.qas.map(q => ({
    ...q, context: paragraph.context, sampleOrder: sha('scoped-reading-repair/v1/question/' + q.id)
  }))))
  .sort((a, b) => a.sampleOrder.localeCompare(b.sampleOrder))
  .slice(0, 48);

const load = path => pathToFileURL(resolve(demoPath, path));
const {createNodePipeline} = await import(load('scripts/node-pipeline.mjs'));
const {createLanguage} = await import(load('docs/language.mjs'));
const artifact = load('docs/build/agent/passage-qa.mjs');
const weights = await readFile(load('docs/build/agent/passage-qa-assets.zip'));
const {openPassageQA} = await import(artifact);
const reader = await openPassageQA({assets: weights});
const resources = {readers: new Map()};
createNodePipeline({resources});
const tools = [searchTool, extractTool, verifyTool];
const elapsed = {syntax: 0, baselineChain: 0, repairGrounding: 0, repairChain: 0};

const normalize = value => value.toLowerCase().replace(/[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~]/gu, '')
  .replace(/\b(?:the|an|a)\b/gu, ' ').trim().replace(/\s+/gu, ' ');
function measure(outcome, row, scores) {
  scores[outcome.kind] = (scores[outcome.kind] ?? 0) + 1;
  const exact = outcome.kind === 'answered' && !row.is_impossible &&
    row.answers.some(gold => normalize(gold.text) === normalize(outcome.answer));
  if (exact) scores.positiveExact++;
  if (outcome.kind === 'abstained' && row.is_impossible) scores.correctAbstentions++;
  if (outcome.kind === 'answered' && !exact) scores.falseAnswers++;
  if (outcome.kind === 'answered' && row.is_impossible) scores.falseAnswersOnImpossible++;
}
async function execute(plan, readingSource, passage) {
  const session = createThinkingSession({definitions: evidenceTools, context: {
    readingSource, passageQA: async () => reader
  }});
  const response = await session.submit({requestText: plan.requestText});
  const calls = response.result?.calls?.map(call => call.handler).join();
  const retrieval = cognitiveResult(response.result ?? {}, searchTool);
  const extraction = cognitiveResult(response.result ?? {}, extractTool);
  const observation = response.observation;
  const citation = observation?.value?.citations?.[0];
  const retrieved = retrieval?.value?.passages?.[0];
  const same = record => record?.id === passage.id && record.text === passage.text && record.sourceType === 'user';
  const span = record => same(record) && Number.isInteger(record.start) && Number.isInteger(record.end) &&
    record.end > record.start && passage.text.slice(record.start, record.end) === observation?.value?.answer;
  if (response.status === 'solved' && observation?.tool === verifyTool && observation.status === 'ok' &&
      observation.complete && observation.epistemic === 'observed' && calls === tools.join() && same(retrieved) &&
      span(citation) && observation.evidence.some(span) && extraction?.value?.answer === observation.value.answer &&
      extraction.value.passageId === passage.id && extraction.value.start === citation.start &&
      extraction.value.end === citation.end && observation.value.answer === response.cnlText)
    return {kind: 'answered', answer: observation.value.answer};
  if (response.status === 'tool_stopped' && calls === tools.slice(0, 2).join() &&
      same(retrieved) && extraction?.status === 'not-found')
    return {kind: 'abstained'};
  return {kind: 'unresolved'};
}

const totals = () => ({answered: 0, abstained: 0, unresolved: 0, positiveExact: 0, correctAbstentions: 0,
  falseAnswers: 0, falseAnswersOnImpossible: 0});
const baseline = totals(), repaired = totals(), recovered = totals();
const missReasons = {};
let recoveredCount = 0;
try {
  for (const row of rows) {
    const readingSource = createReadingSource();
    const passage = await readingSource.set(row.context);
    const language = await createLanguage('brainvss', resources);
    let start = performance.now();
    let reading;
    try {
      reading = await language.read(row.question);
    } finally {
      await language.close();
    }
    elapsed.syntax += performance.now() - start;
    const evidence = {text: row.question, sourceId: passage.id, ...reading};
    const normal = !reading.error && reading.goals?.length === 1
      ? groundPassageQuestion(reading.goals[0].sop, evidence) : {status: 'unmatched'};
    let before = {kind: 'unresolved'}, after = before;
    if (normal.status === 'grounded') {
      start = performance.now();
      before = await execute(normal, readingSource, passage);
      elapsed.baselineChain += performance.now() - start;
      after = before;
    } else {
      start = performance.now();
      const repair = recoverSuppliedPassageQuestion(evidence);
      elapsed.repairGrounding += performance.now() - start;
      if (repair.status === 'grounded') {
        recoveredCount++;
        start = performance.now();
        after = await execute(repair, readingSource, passage);
        elapsed.repairChain += performance.now() - start;
        measure(after, row, recovered);
      } else {
        const kind = reading.unread?.length ? 'unread' : reading.goals?.length === 1 ? 'one-goal' : 'other-goal-count';
        missReasons[kind] = (missReasons[kind] ?? 0) + 1;
      }
    }
    measure(before, row, baseline);
    measure(after, row, repaired);
  }
} finally {
  for (const current of resources.readers.values()) await current.close();
  await reader.close();
}
console.log(JSON.stringify({
  total: rows.length, impossible: rows.filter(row => row.is_impossible).length,
  cohortSha256: sha(rows.map(row => row.id).join('\n')), trainSha256,
  extractorSha256: sha(await readFile(artifact)), weightsSha256: sha(weights),
  baseline, repaired, recoveredCount, recovered, missReasons, milliseconds: elapsed
}, null, 2));
