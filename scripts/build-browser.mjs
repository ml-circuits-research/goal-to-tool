import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { parseSop, serializeCircuit } from '../lib/sop.mjs';
import { encodeInterchangeSop } from '../lib/sop-interchange.mjs';
import { buildToolCatalog, defaultTools } from '../tools/default/index.mjs';
import { knowledgeTools } from '../tools/knowledge-tools.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = new URL('../dist/', import.meta.url);
await mkdir(dist, { recursive: true });
await build({
    absWorkingDir: root,
    entryPoints: { runtime: 'lib/index.mjs', tools: 'tools/index.mjs', knowledge: 'knowledge/browser.mjs' },
    outdir: 'dist',
    outExtension: { '.js': '.mjs' },
    chunkNames: 'chunks/[name]-[hash]',
    platform: 'browser',
    target: 'es2022',
    format: 'esm',
    bundle: true,
    splitting: true,
});
await copyFile(new URL('../node_modules/sql.js/dist/sql-wasm-browser.wasm', import.meta.url), new URL('sql-wasm-browser.wasm', dist));
await copyFile(new URL("../models/intuition-relevance/v2/intuition-relevance-v2.sop", import.meta.url), new URL("intuition-relevance-v2.sop", dist));
await copyFile(new URL("../models/intuition-relevance/v3/intuition-relevance-v3.sop", import.meta.url), new URL("intuition-relevance-v3.sop", dist));
const compiled = ['tools', 'bindings', 'interpretation', 'knowledge', 'manifest', 'schema', 'conversation-schema', 'skills'];
const files = Object.fromEntries(await Promise.all(compiled.map(async profile => {
    const name = profile + '.sop';
    return [name, strToU8(await readFile(new URL('../catalog/default/' + name, import.meta.url), 'utf8'))];
})));
files['arithmetic.sop'] = await readFile(new URL('../skills/arithmetic/grammar.sop', import.meta.url));
files['tools.sop'] = strToU8(encodeInterchangeSop(strFromU8(files['tools.sop']), 'catalog'));
files['knowledge.sop'] = strToU8(encodeInterchangeSop(strFromU8(files['knowledge.sop']), 'knowledge'));
await writeFile(new URL('default-tools.zip', dist), zipSync(files));
await writeFile(new URL('default-knowledge.zip', dist), zipSync({
    'manifest.sop': strToU8(encodeInterchangeSop(await readFile(new URL('../knowledge/default-package.sop', import.meta.url), 'utf8'), 'knowledge')),
    'catalog.sop': files['tools.sop'],
    'knowledge.sop': files['knowledge.sop'],
}));

const conversation = buildToolCatalog([...defaultTools, ...knowledgeTools]);
const conversationFiles = {
    'arithmetic.sop': files['arithmetic.sop'],
    'tools.sop': strToU8(encodeInterchangeSop(conversation.catalogText, 'catalog')),
    'knowledge.sop': strToU8(encodeInterchangeSop(conversation.knowledgeText, 'knowledge')),
    'bindings.sop': strToU8(conversation.bindingText),
    'interpretation.sop': strToU8(conversation.interpretationText),
    'manifest.sop': strToU8(conversation.manifestText),
    'schema.sop': strToU8(conversation.schemaText),
    'skills.sop': strToU8(strFromU8(files['skills.sop']) + await readFile(new URL('../knowledge/capability-skills.sop', import.meta.url), 'utf8')),
};
await writeFile(new URL('conversation-tools.zip', dist), zipSync(conversationFiles));
const checks = await readFile(new URL('../knowledge/default-package.sop', import.meta.url), 'utf8');
const count = defaultTools.length + knowledgeTools.length;
const conversationManifest = serializeCircuit(parseSop(checks).wires.map(wire =>
    wire.type === 'knowledge.check' ? { ...wire, min: count, max: count } : wire));
await writeFile(new URL('conversation-knowledge.zip', dist), zipSync({
    'manifest.sop': strToU8(encodeInterchangeSop(conversationManifest, 'knowledge')),
    'catalog.sop': conversationFiles['tools.sop'],
    'knowledge.sop': conversationFiles['knowledge.sop'],
}));
