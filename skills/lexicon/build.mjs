// Compile the existing SOP worlds' lexical senses for fast, offline lookup.
import {execFileSync} from 'node:child_process';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {strToU8, zipSync} from 'fflate';
import {parseSop} from '../../lib/sop.mjs';
const root = process.argv[2];
if (!root) throw Error('Pass a sop-knowledge-worlds checkout.');
const shards = join(root, 'docs/worlds/k.words/shards');
const entries = new Map();
for (const shard of (await readdir(shards))
  .filter((name) => name.endsWith('.sop'))
  .sort()) {
  const {wires} = parseSop(await readFile(join(shards, shard), 'utf8'));
  for (const wire of wires) {
    if (wire.type !== 'k.words.sense') continue;
    if (
      typeof wire.gloss !== 'string' ||
      !['string', 'boolean', 'number'].includes(typeof wire.word) ||
      !wire.pos ||
      !wire.id.$ref
    )
      throw Error('Invalid sense in ' + shard);
    const key = String(wire.word).toLowerCase();
    if (!entries.has(key)) entries.set(key, []);
    entries
      .get(key)
      .push({id: wire.id.$ref, pos: wire.pos, n: wire.n, gloss: wire.gloss});
  }
}
const revision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
  encoding: 'utf8'
}).trim();
const metadata = {
  source: 'Princeton WordNet 3.1',
  world: 'k.words',
  revision,
  words: entries.size,
  senses: [...entries.values()].reduce((n, v) => n + v.length, 0)
};
const zip = zipSync(
  {
    'manifest.json': strToU8(JSON.stringify(metadata)),
    'senses.json': strToU8(JSON.stringify([...entries])),
    LICENSE: await readFile(join(root, 'sources/wordnet/exc/LICENSE'))
  },
  {mtime: new Date('2000-01-01T00:00:00Z')}
);
await writeFile(new URL('lexicon.zip', import.meta.url), zip);
console.log(metadata);
