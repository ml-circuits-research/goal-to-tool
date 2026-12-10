import {parseSop} from '../../lib/sop.mjs';
import {readZipFiles} from '../../knowledge/zip-files.mjs';
import {field, result} from '../../tools/default/reasoning-common.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';

const unmatched = Object.freeze({status: 'unmatched'});
const nounPhrase = "[\\p{L}][\\p{L}'’-]*(?:\\s+[\\p{L}][\\p{L}'’-]*){0,4}";
const frames = [
  [
    'copula',
    new RegExp(
      '^what (?:is|are) (?:(?:a|an) )?(' + nounPhrase + ')[?.!]*$',
      'iu'
    )
  ],
  [
    'define',
    new RegExp(
      '^(?:please )?define (?:the word )?(' + nounPhrase + ')[?.!]*$',
      'iu'
    )
  ],
  [
    'mean',
    new RegExp(
      '^what does (?:the word )?(' + nounPhrase + ') mean[?.!]*$',
      'iu'
    )
  ]
];
const normalize = (word) => word.trim().toLowerCase().replace(/\s+/gu, ' ');
const allowed = (wire, fields) =>
  Object.keys(wire).every((key) => ['id', 'type', ...fields].includes(key));

/** Require agreement on the entire term, including modifiers, before lookup. */
export function groundDefinition(sop, {text = '', intent} = {}) {
  let wires;
  try {
    ({wires} = parseSop(sop));
  } catch {
    return unmatched;
  }
  if (wires.length !== 1) return unmatched;
  const [root] = wires;
  for (const [frame, pattern] of frames) {
    const match = pattern.exec(text.trim());
    if (!match) continue;
    let word;
    if (
      frame === 'copula' &&
      root.type === 'semantic-goal.query' &&
      allowed(root, ['concept', 'property'])
    ) {
      word = [...[root.property ?? []].flat(), root.concept].join(' ');
    } else if (
      frame === 'define' &&
      root.type === 'semantic-goal.task' &&
      root.concept === 'define' &&
      root.agent === 'assistant' &&
      allowed(root, ['concept', 'agent', 'theme'])
    ) {
      word = root.theme;
    } else if (
      frame === 'mean' &&
      root.type === 'semantic-goal.query' &&
      root.concept === 'mean' &&
      root.theme === 'asked' &&
      (root.tense === undefined || root.tense === 'present') &&
      allowed(root, ['concept', 'tense', 'agent', 'theme'])
    ) {
      word = root.agent;
    }
    if (typeof word === 'string' && normalize(word) === normalize(match[1])) {
      const input = {
        word: normalize(word),
        ...(frame === 'copula' && {partOfSpeech: 'noun'})
      };
      return {
        status: 'grounded',
        tool: 'dictionary.define',
        skill: 'word-definition',
        ...(intent && {intent}),
        requestText: cognitiveRequest(intent ?? 'dictionary.define', input),
        evidence: {frame, term: input.word}
      };
    }
  }
  return unmatched;
}

export async function loadLexiconZip(bytes) {
  const files = await readZipFiles(bytes, {
    maxBytes: 16 * 1024 * 1024,
    maxFiles: 3
  });
  const metadata = JSON.parse(files.get('manifest.json')),
    index = new Map(JSON.parse(files.get('senses.json')));
  if (
    !files.has('LICENSE') ||
    metadata.words !== index.size ||
    metadata.world !== 'k.words'
  )
    throw Error('Invalid lexical knowledge pack.');
  return {
    metadata,
    lookup(word) {
      return index.get(normalize(word)) ?? [];
    }
  };
}
export const lexicalTools = [
  {
    name: 'dictionary.define',
    family: 'knowledge',
    kind: 'read',
    description:
      'Look up an exact word or expression in the packaged English lexical knowledge.',
    semantics:
      'Give attested senses, with their source wire identifiers. Multiple senses are displayed separately.',
    limits: 'Returns up to three senses of an exact headword.',
    inputFields: [
      field('word', 'string'),
      field('partOfSpeech', 'string', false)
    ],
    sample: {input: {word: 'compass'}},
    async run({word, partOfSpeech}, {lexicon, signal} = {}) {
      signal?.throwIfAborted();
      if (
        !lexicon ||
        typeof word !== 'string' ||
        !word.trim() ||
        word.length > 160
      )
        return result({}, 'A word and a lexical knowledge pack are required.', {
          status: 'invalid'
        });
      const book = await lexicon();
      signal?.throwIfAborted();
      const senses = book
        .lookup(word)
        .filter((s) => !partOfSpeech || s.pos === partOfSpeech);
      if (!senses.length)
        return result(
          {word},
          'The lexical knowledge pack has no definition for “' + word + '”.',
          {status: 'not-found', epistemic: 'observed'}
        );
      const shown = senses.slice(0, 3),
        source = book.metadata.source;
      const summary = shown
        .map((s, i) => (shown.length > 1 ? i + 1 + '. ' : '') + s.gloss)
        .join('\n');
      return result(
        {word, senses: shown, total: senses.length, source},
        word + ' (' + source + ')\n' + summary,
        {
          epistemic: 'observed',
          evidence: shown.map(({id}) => ({id, source}))
        }
      );
    }
  }
];
