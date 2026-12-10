import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stories} from './natural-panel.mjs';

const [checkout, reader = 'brainvss'] = process.argv.slice(2);
if (!checkout) throw Error('Usage: node audit-receipts.mjs DEMO_CHECKOUT [READER]');
const {createNodePipeline} = await import(pathToFileURL(resolve(checkout, 'scripts/node-pipeline.mjs')));
const normalize = (value) => value.toLowerCase().normalize('NFKC')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(the|a|an) /u, '');
const resources = {readers: new Map()};
const verify = (detail, event, story) => {
  const entries = Array.isArray(detail) ? detail : [detail];
  const verified = entries.findLast((entry) => entry.status === 'solved' &&
    entry.calls?.some(({handler}) => ['knowledge.verify-passage-answer', 'knowledge.verify-selected-passage'].includes(handler)));
  if (!verified?.observation || typeof event.answer !== 'string') return false;
  if (verified.observation.value?.answer !== event.answer) return false;
  return Boolean(event.sources?.some(({start, end, sourceType}) =>
    sourceType === 'user' && Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
    story.slice(start, end) === event.answer));
};
const outcomes = [];
try {
  for (const row of stories) {
    const pipeline = createNodePipeline({resources, readingText: row.passage});
    const turns = [];
    try {
      for (const [i, text] of [...row.history, row.followup].entries()) {
        let reply, detail;
        await pipeline.handleTurn({id: i + 1, reader, spell: true, text}, (event) => {
          if (event.stage === 3) detail = JSON.parse(event.detail);
          if (typeof event.answer === 'string') reply = event;
        });
        const verified = verify(detail, reply, row.passage);
        turns.push({answer: reply.answer, verified});
      }
    } finally {
      await pipeline.close();
    }
    const matched = row.target && turns[row.target.turn - 1].verified &&
      normalize(turns[row.target.turn - 1].answer) === normalize(row.target.antecedent);
    const final = turns.at(-1);
    outcomes.push({
      id: row.id,
      positive: Boolean(row.target),
      verifiedReceipts: turns.slice(0, -1).filter(({verified}) => verified).length,
      targetReceipt: Boolean(matched),
      finalVerified: final.verified,
      finalExact: Boolean(row.target && final.verified &&
        normalize(final.answer) === normalize(row.target.answer))
    });
  }
} finally {
  await Promise.all([...resources.readers.values()].map((model) => model.close()));
  await resources.spellChecker?.close();
}
console.log(JSON.stringify({reader, outcomes}, null, 2));
