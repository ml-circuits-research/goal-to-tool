import {writeFile} from 'node:fs/promises';
import {generateCorpus} from './corpus.mjs';
import {encodeGraph} from './features.mjs';

const path = process.argv[2];
if (!path) throw Error('Expected an output JSONL path for the training partition.');
const lines = generateCorpus('train').map(episode => JSON.stringify({
  ...encodeGraph(episode.goal, episode.candidates),
  labels: episode.labels.map(label => label.relevance),
}));
await writeFile(path, lines.join('\n') + '\n');
