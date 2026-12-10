import { cp, copyFile, mkdir, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { parseSop, serializeCircuit } from '../lib/sop.mjs';
import { encodeInterchangeSop } from '../lib/sop-interchange.mjs';
import { buildToolCatalog } from '../tools/default/index.mjs';
import { conversationToolDefinitions } from '../tools/conversation-tools.mjs';
import { buildPassageQA } from '../skills/passage-qa/build.mjs';
import { readPassageRelations } from '../skills/evidence-qa/build-relation-asset.mjs';
import { buildFactualKnowledge } from '../skills/factual/build.mjs';
import {buildCatalogFactDatabase} from '../skills/catalog-read/build.mjs';
import {catalogFactSources,catalogFactPolicies} from '../skills/catalog-read/sources.mjs';
import { buildSchemaVocabulary } from '../skills/schema-vocabulary/build.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = new URL('../dist/', import.meta.url);
const passageRelations = await readPassageRelations();
await mkdir(dist, { recursive: true });
const bundle = await build({
    absWorkingDir: root,
    entryPoints: { runtime: 'lib/index.mjs', tools: 'tools/index.mjs', knowledge: 'knowledge/browser.mjs',
        'schema-vocabulary': 'skills/schema-vocabulary/browser.mjs', 'catalog-facts': 'skills/catalog-read/browser.mjs' },
    outdir: 'dist',
    outExtension: { '.js': '.mjs' },
    chunkNames: 'chunks/[name]-[hash]',
    platform: 'browser',
    target: 'es2022',
    format: 'esm',
    bundle: true,
    splitting: true,
    metafile: true,
});
await copyFile(new URL('../node_modules/sql.js/dist/sql-wasm-browser.wasm', import.meta.url), new URL('sql-wasm-browser.wasm', dist));
await build({
    absWorkingDir: root,
    entryPoints: ['skills/intuition-graph/model.mjs'],
    outfile: fileURLToPath(new URL('intuition-graph.mjs', dist)),
    platform: 'browser',
    target: 'es2022',
    format: 'esm',
    bundle: true,
});
await copyFile(new URL('../skills/intuition-graph/intuition-graph.zip', import.meta.url), new URL('intuition-graph.zip', dist));

const zip = files => zipSync(files, { mtime: new Date('2000-01-01T00:00:00Z') });
for (const version of ['v2', 'v3']) {
    const filename = 'intuition-relevance-' + version;
    const modelDirectory = new URL('../models/intuition-relevance/' + version + '/', import.meta.url);
    const model = await readFile(new URL(filename + '.sop', modelDirectory));
    await writeFile(new URL(filename + '.sop', dist), model);
    await writeFile(new URL(filename + '.zip', dist), zip({
        'model.sop': model,
        'training.sop': await readFile(new URL('training.sop', modelDirectory)),
        'comparison.sop': await readFile(new URL('comparison.sop', modelDirectory)),
    }));
}
const compiled = ['tools', 'bindings', 'interpretation', 'knowledge', 'manifest', 'schema', 'conversation-schema', 'skills'];
const files = Object.fromEntries(await Promise.all(compiled.map(async profile => {
    const name = profile + '.sop';
    return [name, strToU8(await readFile(new URL('../catalog/default/' + name, import.meta.url), 'utf8'))];
})));
files['arithmetic.sop'] = await readFile(new URL('../skills/arithmetic/grammar.sop', import.meta.url));
files['tools.sop'] = strToU8(encodeInterchangeSop(strFromU8(files['tools.sop']), 'catalog'));
files['knowledge.sop'] = strToU8(encodeInterchangeSop(strFromU8(files['knowledge.sop']), 'knowledge'));
await writeFile(new URL('default-tools.zip', dist), zip(files));
await writeFile(new URL('default-knowledge.zip', dist), zip({
    'manifest.sop': strToU8(encodeInterchangeSop(await readFile(new URL('../knowledge/default-package.sop', import.meta.url), 'utf8'), 'knowledge')),
    'catalog.sop': files['tools.sop'],
    'knowledge.sop': files['knowledge.sop'],
}));

const conversation = buildToolCatalog(conversationToolDefinitions);
const conversationFiles = {
    'consumer.sop': await readFile(new URL('../skills/agenda-routing/consumer.sop', import.meta.url)),
    'catalog-read.sop': Buffer.from((await Promise.all(catalogFactPolicies.map(name=>
        readFile(new URL('../skills/catalog-read/'+name,import.meta.url),'utf8')))).join('\n')),
    'catalog-native-goals.sop': await readFile(new URL('../skills/catalog-read/native-goals.sop',import.meta.url)),
    'catalog-continuation-routing.sop': await readFile(new URL('../skills/catalog-read/continuation-routing.sop',import.meta.url)),
    'catalog-reference-grammar.sop': Buffer.from((await Promise.all([
        '../skills/source-dialogue-grammar/grammar/pronouns.sop','../skills/catalog-read/reference-forms.sop'
    ].map(name=>readFile(new URL(name,import.meta.url),'utf8')))).join('\n')),
    'workspace-read.sop': await readFile(new URL('../skills/dialogue/workspace-read.sop', import.meta.url)),
    'routing.sop': strToU8((await Promise.all([
        readFile(new URL('../skills/agenda-routing/policy.sop', import.meta.url), 'utf8'),
        readFile(new URL('../skills/agenda-routing/consumer-intents.sop', import.meta.url), 'utf8'),
        readFile(new URL('../skills/reference-request/routing.sop', import.meta.url), 'utf8'),
        readFile(new URL('../skills/schema-vocabulary/routing.sop', import.meta.url), 'utf8'),
        readFile(new URL('../catalog/default/intent-providers.sop', import.meta.url), 'utf8'),
    ])).join('\n')),
    'passage-dialogue.sop': await readFile(new URL('../skills/passage-dialogue/knowledge.sop', import.meta.url)),
    'passage-relations.sop': strToU8(passageRelations),
    'passage-relation-schema.sop': await readFile(new URL('../skills/evidence-qa/relation-schema.sop', import.meta.url)),
    'arithmetic.sop': files['arithmetic.sop'],
    'tools.sop': strToU8(encodeInterchangeSop(conversation.catalogText, 'catalog')),
    'knowledge.sop': strToU8(encodeInterchangeSop(conversation.knowledgeText, 'knowledge')),
    'bindings.sop': strToU8(conversation.bindingText),
    'interpretation.sop': strToU8(conversation.interpretationText),
    'manifest.sop': strToU8(conversation.manifestText),
    'schema.sop': strToU8(conversation.schemaText),
    'skills.sop': strToU8(strFromU8(files['skills.sop']) + await readFile(new URL('../knowledge/capability-skills.sop', import.meta.url), 'utf8')),
};
await writeFile(new URL('conversation-tools.zip', dist), zip(conversationFiles));
const checks = await readFile(new URL('../knowledge/default-package.sop', import.meta.url), 'utf8');
const count = conversationToolDefinitions.length;
const conversationManifest = serializeCircuit(parseSop(checks).wires.map(wire =>
    wire.type === 'knowledge.check' ? { ...wire, min: count, max: count }
        : wire.type === 'knowledge.package' ? { ...wire, name: 'conversation-tool-capabilities' } : wire));
await writeFile(new URL('conversation-knowledge.zip', dist), zip({
    'manifest.sop': strToU8(encodeInterchangeSop(conversationManifest, 'knowledge')),
    'catalog.sop': conversationFiles['tools.sop'],
    'knowledge.sop': conversationFiles['knowledge.sop'],
}));

await copyFile(new URL('../skills/lexicon/lexicon.zip', import.meta.url), new URL('lexicon.zip',dist));
await copyFile(new URL('../skills/world-facts/assets/world-facts.zip', import.meta.url), new URL('world-facts.zip', dist));
const proofDirectory = new URL('../skills/proof-query/', import.meta.url);
await writeFile(new URL('proof-example.zip', dist), zip({
    'schema.sop': await readFile(new URL('schema.sop', proofDirectory)),
    'example.sop': await readFile(new URL('example.sop', proofDirectory)),
}));
await buildPassageQA(fileURLToPath(dist));
for (const skill of ['passage-search', 'world-catalog']) {
    await cp(new URL('../skills/' + skill + '/assets/', import.meta.url), new URL(skill + '/', dist), {recursive: true});
}
// Clear the training archive left by older builds. Applications supply their own knowledge.
await rm(new URL('qa-questions.zip', dist), {force: true});
await buildFactualKnowledge(fileURLToPath(new URL('factual-knowledge.zip', dist)));
const selectionDirectory = new URL('../skills/skill-selection/', import.meta.url);
await writeFile(new URL('skill-selection.zip', dist), zip({
    'model.sop': await readFile(new URL('model.sop', selectionDirectory)),
    'evaluation.sop': await readFile(new URL('evaluation.sop', selectionDirectory)),
}));

const chunks = new URL('chunks/', dist);
const currentChunks = new Set(Object.keys(bundle.metafile.outputs)
    .filter(path => path.startsWith('dist/chunks/')).map(path => basename(path)));
for (const name of await readdir(chunks)) {
    if (/^[a-z0-9_-]+-[A-Z0-9]{8}\.mjs$/u.test(name) && !currentChunks.has(name))
        await unlink(new URL(name, chunks));
}

await buildSchemaVocabulary(fileURLToPath(dist));
for(const spec of Object.values(catalogFactSources))
    await buildCatalogFactDatabase(spec,fileURLToPath(new URL('catalog-facts/',dist)));
