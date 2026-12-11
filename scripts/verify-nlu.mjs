import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createGraphCompositionalStrategy } from '../skills/knowledge-graph/compositional.mjs';
import { buildToolCatalog } from '../tools/default/catalog.mjs';
import { catalogSchemas,loadCatalog } from '../lib/contracts.mjs';
import { nativeSchemas } from '../lib/native-facts.mjs';
import { packageSchemas } from '../knowledge/knowledge-package.mjs';
import { parseSop } from '../lib/sop.mjs';
import { decodeInterchangeSop, encodeInterchangeSop, interchangeSchemaText } from '../lib/sop-interchange.mjs';
import { archiveMetadata } from '../skills/qa-retrieval/build.mjs';
import { semanticGoalSchema } from '../lib/semantic-goal.mjs';
import { readPropertyPatterns } from '../skills/property-goal/build-asset.mjs';
import { readPassageRelations } from '../skills/evidence-qa/build-relation-asset.mjs';

const upstream = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : new URL('../../soplang-nlu/', import.meta.url);
const { checkCircuit, checkSchema, loadSchema } = await import(new URL('lib/schema.mjs', upstream));
// World modules preserve qualified provenance slots and use their publishing world's schema dialect.
const sourceGrammarDirectory = 'source-dialogue-grammar/grammar/';
async function verifySourceGrammar(schemaText, base) {
    const {World} = await import(new URL('../../sop-knowledge-worlds/tools/sopworld/sopworld.mjs', import.meta.url));
    const world = new World({library: {'w.lang.en': schemaText}});
    const schema = world.use('w.lang.en');
    assert.equal(schema.ok, true, JSON.stringify(schema.violations));
    const shards = (await readdir(base)).filter(name => name.endsWith('.sop') && name !== 'schema.sop').sort();
    assert.ok(shards.length);
    for (const name of shards) {
        const loaded = world.tell(await readFile(new URL(name, base), 'utf8'));
        assert.equal(loaded.ok, true, name + ': ' + JSON.stringify(loaded.violations));
    }
    return shards.length;
}
let worldShards = 0;
let upstreamModules = 0;
for (const directory of ['schemas', 'skills']) {
    const base = new URL('../' + directory + '/', import.meta.url);
    for (const file of await readdir(base, {recursive: true})) {
        if (!file.endsWith('.sop')) continue;
        const text = await readFile(new URL(file, base), 'utf8');
        if (!/^@[\w.-]+\s+core\.module\s/m.test(text)) continue;
        if (directory === 'skills' && file === sourceGrammarDirectory + 'schema.sop') {
            worldShards = await verifySourceGrammar(text, new URL(sourceGrammarDirectory, base));
            continue;
        }
        assert.deepEqual(checkSchema(text), [], directory + '/' + file);
        upstreamModules++;
    }
}
const relationSchema = await readFile(new URL('../skills/evidence-qa/relation-schema.sop', import.meta.url), 'utf8');
const relationSource = await readPassageRelations();
assert.deepEqual(checkCircuit(relationSource, loadSchema(relationSchema)), [], 'skills/evidence-qa/relations.sop');
const propertySchema = await readFile(new URL('../skills/property-goal/schema.sop', import.meta.url), 'utf8');
assert.deepEqual(checkCircuit(await readPropertyPatterns(), loadSchema(propertySchema)), [], 'skills/property-goal/patterns.sop');
console.log('Validated standalone passage relations and property goal patterns with their portable assets.');
const schemaText = await readFile(new URL('../schemas/semantic-goal.sop', import.meta.url), 'utf8');
assert.deepEqual(checkSchema(schemaText), []);
const schema = loadSchema(schemaText);
const base = schema.types['semantic-goal.wire'];
assert.deepEqual(semanticGoalSchema.order, base.order);
assert.deepEqual(semanticGoalSchema.types, Object.keys(schema.types).filter(type => schema.types[type].exported));
for (const key of base.order) {
    const { kinds, options, targets, many } = base.slots[key];
    assert.deepEqual(semanticGoalSchema.slots[key], { kinds, options, targets, many }, key);
}

const interchange = {};
for (const profile of ['catalog', 'knowledge']) {
    const text = await readFile(new URL('../schemas/interchange-' + profile + '.sop', import.meta.url), 'utf8');
    assert.equal(text, interchangeSchemaText(profile));
    assert.deepEqual(checkSchema(text), []);
    interchange[profile] = loadSchema(text);
}
// Numeric values can occur in typed fields, generic terms, and open extension
// fields. Scientific notation remains valid under core's atom classification.
const numericInterchange = {
    catalog: '@tool tool.spec name="precision" handler="precision" kind="pure" cost=0.25 retries=0 idempotent=true\n'
        + '@argument tool.argv tool=$tool order=1 value=-0.125\n'
        + '@pattern kb.pattern concept="measurement" amount=.5 uncertainty=1e-9\n',
    knowledge: '@measurement kb.fact concept="measurement" total=2.75 residual=-.0625 precision=-2.5e-9\n'
        + '@evidence kb.evidence fact=$measurement observedAt=1.25 source="clock"\n'
        + '@scalar semantic-goal.info concept="number" theme=-1.5 theme=2e-8\n'
};
const expectedNumeric = {
    catalog: [{cost:0.25,retries:0},{order:1,value:-0.125},{amount:0.5,uncertainty:1e-9}],
    knowledge: [{total:2.75,residual:-0.0625,precision:-2.5e-9},{observedAt:1.25},{theme:[-1.5,2e-8]}]
};
for (const [profile, source] of Object.entries(numericInterchange)) {
    const encoded = encodeInterchangeSop(source, profile);
    assert.deepEqual(checkCircuit(encoded, interchange[profile]), [], profile + ' numeric interoperability');
    const decoded = parseSop(decodeInterchangeSop(encoded, profile)).wires;
    assert.deepEqual(decoded, parseSop(source).wires);
    expectedNumeric[profile].forEach((expected, index) => {
        for (const [key, value] of Object.entries(expected))
            assert.deepEqual(decoded[index][key], value, profile + ' numeric field ' + key);
    });
}

for (const [folder, filename, schemaFile = 'schema.sop'] of [
    ['arithmetic', 'grammar.sop'], ['passage-search', 'controls.sop'], ['typed-obligations','vocabulary.sop'], ['calendar-day','months.sop'],
    ['agenda-routing', 'consumer.sop', 'consumer-schema.sop'], ['agenda-routing', 'consumer-intents.sop'],
    ['agenda-routing', 'policy.sop'], ['agenda-routing', '../../catalog/default/intent-providers.sop'],
    ['reference-request', 'routing.sop', '../agenda-routing/schema.sop'],
    ['rdf-source', 'yago-birth-collection.sop', 'typed-obligations-schema.sop'],
    ['rdf-source', 'yago-birth-vocabulary.sop', '../typed-obligations/schema.sop'],
    ['catalog-read', 'pantheon.sop'], ['catalog-read', 'geonames.sop'],
    ['catalog-read', 'continuation-routing.sop', '../agenda-routing/schema.sop'],
    ['schema-vocabulary', 'routing.sop', '../agenda-routing/schema.sop'],
    ['remembered-article', 'routing.sop', '../agenda-routing/schema.sop'],
    ['semantic-evidence-search', 'supporting-excerpt-intent.sop', '../agenda-routing/schema.sop'],
    ['passage-dialogue', 'knowledge.sop'], ['qa-retrieval', 'roles.sop'],
    ['compositional-query', 'roles.sop'], ['knowledge-graph', 'compositional-source.sop', 'compositional-schema.sop'],
]) {
    const base = new URL('../skills/' + folder + '/', import.meta.url);
    const schemaText = await readFile(new URL(schemaFile, base), 'utf8');
    assert.deepEqual(checkSchema(schemaText), [], folder + ' schema');
    const schema = loadSchema(schemaText);
    assert.deepEqual(checkCircuit(await readFile(new URL(filename, base), 'utf8'), schema), [], folder + '/' + filename);
    if (folder === 'qa-retrieval') assert.deepEqual(checkCircuit(archiveMetadata(), schema), [], 'qa.archive');
}

for(const filename of ['catalog-read/native-goals.sop','catalog-read/attested-goals.sop','calendar-day/query.sop']) {
    const catalogGoals=await readFile(new URL('../skills/'+filename,import.meta.url),'utf8');
    const catalogGoalWire=encodeInterchangeSop(catalogGoals,'catalog');
    assert.deepEqual(checkCircuit(catalogGoalWire,interchange.catalog),[],filename);
    assert.deepEqual(parseSop(decodeInterchangeSop(catalogGoalWire,'catalog')).wires,parseSop(catalogGoals).wires);
}

const {cardinalityTools}=await import('../skills/compositional-query/cardinality.mjs');
const graphCompositionFiles=['compositional-query/roles.sop','compositional-query/identity-goals.sop','compositional-query/native-goals.sop','compositional-query/described-goals.sop','compositional-query/cardinality-goals.sop',
    'knowledge-graph/compositional-source.sop','knowledge-graph/compositional-contract.sop'];
const [rolesText,identityText,nativeText,describedText,cardinalityText,sourceText,contractText]=await Promise.all(graphCompositionFiles.map(file=>
    readFile(new URL('../skills/'+file,import.meta.url),'utf8')));
const composition=createGraphCompositionalStrategy({rolesText,sourceText,contractText});
const compositionCatalog=[buildToolCatalog([...composition.tools,...cardinalityTools]).catalogText,identityText,nativeText,describedText,cardinalityText,composition.catalogText].join('\n');
loadCatalog(compositionCatalog);
const compositionWires=encodeInterchangeSop(compositionCatalog,'catalog');
assert.deepEqual(checkCircuit(compositionWires,interchange.catalog),[],'compiled graph composition catalog');
assert.deepEqual(parseSop(decodeInterchangeSop(compositionWires,'catalog')).wires,parseSop(compositionCatalog).wires);

const [{createRelationHypothesisStrategy},{createGraphHypothesisBackend}]=await Promise.all([
    import('../skills/property-hypotheses/strategy.mjs'),import('../skills/knowledge-graph/hypotheses.mjs'),
]);
const [hypothesisGoal,hypothesisSource,hypothesisSchema]=await Promise.all([
    'property-hypotheses/goal.sop','knowledge-graph/hypothesis-source.sop','knowledge-graph/hypothesis-schema.sop',
].map(file=>readFile(new URL('../skills/'+file,import.meta.url),'utf8')));
assert.deepEqual(checkCircuit(hypothesisSource,loadSchema(hypothesisSchema)),[],'graph hypothesis source declaration');
const hypothesisStrategy=createRelationHypothesisStrategy({catalogText:hypothesisGoal,openIndex:async()=>undefined,
    backends:[createGraphHypothesisBackend({sourceText:hypothesisSource})]});
const [{namedCatalogTool},{semanticTool}]=await Promise.all([
    import('../skills/catalog-read/native-focus.mjs'),import('../tools/default/semantic-tool.mjs'),
]);
const propertyGoals=await readFile(new URL('../skills/catalog-read/native-goals.sop',import.meta.url),'utf8');
const hypothesisCatalog=[buildToolCatalog([semanticTool(namedCatalogTool),...hypothesisStrategy.tools]).catalogText,
    propertyGoals,hypothesisStrategy.catalogText].join('\n');
loadCatalog(hypothesisCatalog);
const hypothesisWire=encodeInterchangeSop(hypothesisCatalog,'catalog');
assert.deepEqual(checkCircuit(hypothesisWire,interchange.catalog),[],'compiled hypothesis catalog');
assert.deepEqual(parseSop(decodeInterchangeSop(hypothesisWire,'catalog')).wires,parseSop(hypothesisCatalog).wires);

const nativeTypes = { ...nativeSchemas, ...packageSchemas };
const carrier = new Set(['semantic-goal.info', 'semantic-goal.attachment']);
const counts = { semanticGoal: 0, catalog: 0, knowledge: 0 };
for (const directory of ['catalog', 'data', 'examples', 'models', 'runs']) {
    const folder = new URL('../' + directory + '/', import.meta.url);
    for (const file of await readdir(folder, { recursive: true })) {
        if (!file.endsWith('.sop')) continue;
        const source = await readFile(new URL(file, folder), 'utf8');
        const lines = source.split('\n').filter(line => line.trim() && !line.trimStart().startsWith('#'));
        if (!lines.length) continue;
        if (lines.every(line => /^@\S+\s+semantic-goal\./u.test(line))) {
            assert.deepEqual(checkCircuit(source, schema), [], directory + '/' + file);
            counts.semanticGoal++;
            continue;
        }
        const wires = parseSop(source).wires;
        const types = wires.map(wire => wire.type);
        let profile;
        if (types.every(type => Object.hasOwn(catalogSchemas, type))) profile = 'catalog';
        else if (types.some(type => Object.hasOwn(nativeTypes, type)) &&
            types.every(type => Object.hasOwn(nativeTypes, type) || carrier.has(type))) profile = 'knowledge';
        if (!profile) continue;
        const converted = encodeInterchangeSop(source, profile);
        assert.deepEqual(checkCircuit(converted, interchange[profile]), [], directory + '/' + file);
        assert.deepEqual(parseSop(decodeInterchangeSop(converted, profile)).wires, wires, directory + '/' + file);
        counts[profile]++;
    }
}
console.log('Validated ' + worldShards + ' original world grammar shards against their native module.');
console.log('Validated with soplang-nlu: '+upstreamModules+' upstream schema modules, ' + counts.semanticGoal + ' semantic-goal circuits, ' + counts.catalog + ' catalog circuits and ' + counts.knowledge + ' knowledge circuits.');
