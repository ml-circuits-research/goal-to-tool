import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {checkKnowledgePackage, importKnowledgeZip, loadKnowledgeZip, openSqliteFactStore, previewKnowledgeZip} from '../../knowledge/node.mjs';
import {openBrowserSqliteFactStore} from '../../knowledge/browser.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {cognitiveRequest} from '../../tools/default/index.mjs';
import {buildFactualKnowledge} from './build.mjs';
import {structuredPropertyTools} from '../catalog-read/structured-property.mjs';
import {groundGraphCatalogProperty} from '../knowledge-graph/tools.mjs';
import {declareFocusedCatalog,focusedCatalogTool,namedCatalogTool,readCatalogGoalResult} from '../catalog-read/native-focus.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {answerFactualQuery, factualTools, readFactualQuery} from './index.mjs';

const cases = [
    ['@g semantic-goal.query concept="capital" possessor=$e\n@e semantic-goal.info name="New" name="Zealand"', 'Wellington', 'GeoNames'],
    ['@g semantic-goal.query concept="capital" possessor=$e\n@e semantic-goal.info name="Cape" name="Verde"', 'Praia', 'GeoNames'],
    ['@g semantic-goal.query concept="currency" property=$q\n@q semantic-goal.query concept="use" tense=present agent="Japan"', 'Yen (JPY)', 'GeoNames'],
    ['@g semantic-goal.query concept="code" property="phone" purpose="Lebanon"', '+961', 'GeoNames'],
    ['@g semantic-goal.query concept="number" property="atomic" possessor="Tungsten"', '74', 'PubChem Elements'],
    ['@g semantic-goal.query concept="symbol" possessor="Selenium"', 'Se', 'PubChem Elements'],
    ['@g semantic-goal.query concept="weight" property="atomic" possessor="W"', '183.84', 'PubChem Elements'],
];
const unknown = '@g semantic-goal.query concept="capital" possessor="Antarctica"';

test('import the same packaged facts into Node and browser SQLite and answer held-out entity/attribute pairs', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'factual-test-'));
    t.after(() => rm(dir, {recursive: true, force: true}));
    const info = await buildFactualKnowledge(join(dir, 'world.zip'));
    assert.equal(info.countries, 250);
    assert.equal(info.elements, 118);
    const pkg = await loadKnowledgeZip(await readFile(info.output));
    const native = await openSqliteFactStore({path: ':memory:', catalog: pkg.catalog});
    const wasmBinary = await readFile(new URL('../../node_modules/sql.js/dist/sql-wasm-browser.wasm', import.meta.url));
    const browser = await openBrowserSqliteFactStore({catalog: pkg.catalog, wasmBinary});
    t.after(() => Promise.all([native.close(), browser.close()]));
    for (const store of [native, browser]) {
        const preview = await previewKnowledgeZip(pkg, {store});
        assert.equal(preview.ok, true);
        assert.equal(preview.counts.insert, info.facts);
        const imported = await importKnowledgeZip(pkg, {store, expectedDigest: preview.digest, expectedSnapshot: preview.snapshot});
        assert.equal(imported.ok, true);
        assert.equal((await checkKnowledgePackage(pkg, {store})).ok, true);
        for (const [at, [sop, value, source]] of cases.entries()) {
            const answer = await answerFactualQuery(sop, {store});
            assert.equal(answer.status, at===2||at===3?'partial':'ok', sop);
            if(at===2||at===3)assert.equal(answer.epistemic,'candidate',sop);
            assert.equal(answer.value.values[0].value, value, sop);
            assert.equal(answer.evidence[0].source, source, sop);
            assert.equal(answer.evidence[0].observedAt, null, sop);
        }
        assert.equal((await answerFactualQuery(cases[6][0], {store})).value.values[0].unit, 'u');
        const modified = await answerFactualQuery('@g semantic-goal.query concept="capital" property="city" possessor="Poland"', {store});
        assert.equal(modified.value.values[0].value, 'Warsaw');
        const ambiguous = await answerFactualQuery('@g semantic-goal.query concept="capital" possessor="Congo"', {store});
        assert.equal(ambiguous.status, 'ambiguous');
        assert.equal(ambiguous.value.options.length, 2);
        const colliding = await answerFactualQuery('@g semantic-goal.query concept="number" property="atomic" possessor="Fr"', {store});
        assert.equal(colliding.status, 'ambiguous');
        assert.deepEqual(new Set(colliding.value.options), new Set(['France', 'Francium']));
        assert.equal((await answerFactualQuery(unknown, {store})).status, 'unknown');
        assert.equal((await answerFactualQuery('@g semantic-goal.query concept="color" possessor="France"', {store})).status, 'unknown');
        assert.equal((await answerFactualQuery('@g semantic-goal.query concept="capital" tense=past possessor="France"', {store})).status, 'unsupported');
    }

    const [factual]=structuredPropertyTools;
    const definitions=[namedCatalogTool,focusedCatalogTool,{...factual,name:'provider.imported-snapshot'}].map(semanticTool);
    const compiled=declareFocusedCatalog(buildToolCatalog(definitions),
        await readFile(new URL('../catalog-read/native-goals.sop',import.meta.url),'utf8'));
    const property=groundGraphCatalogProperty(cases[5][0],{text:'What is the symbol for selenium?'});
    const verified=await createThinkingSession({definitions,compiled,context:{factualStore:{
        query:(...args)=>native.query(...args),
        describeSource:name=>({url:[...pkg.manifest.sources.values()].find(row=>row.name===name)?.uri,
            packageDigest:pkg.digest})
    }}})
        .submitText(property.requestText);
    assert.equal(verified.status,'solved',verified.cnlText);
    const observation=readCatalogGoalResult(verified);
    assert.equal(observation.tool,'provider.imported-snapshot');
    assert.equal(observation.value.entity,'pubchem:element:34');
    assert.equal(observation.value.values[0].value,'Se');
    assert.equal(observation.value.citations[0].source,'PubChem Elements');
    assert.equal(observation.value.citations[0].id,observation.value.values[0].id);
    assert.equal(observation.value.citations[0].packageDigest,pkg.digest);
    assert.match(observation.value.citations[0].url,/^https:\/\/pubchem\.ncbi\.nlm\.nih\.gov\//);

    const session = createThinkingSession({sessionId: 'factual_roundtrip', definitions: factualTools, context: {factualStore: browser}});
    const input = cognitiveRequest('knowledge.lookup-fact', {sop: cases[4][0]});
    const answered = await session.submitText(input);
    assert.equal(answered.status, 'solved');
    assert.equal(answered.observation.complete, true);
    assert.match(answered.cnlText, /Atomic number of Tungsten is 74\. Source PubChem Elements\./u);
    assert.equal(answered.observation.evidence[0].source, 'PubChem Elements');
    const missing = await session.submitText(cognitiveRequest('knowledge.lookup-fact', {sop: unknown}));
    assert.notEqual(missing.status, 'solved');
    assert.equal(missing.observation.complete, false);
    assert.equal(missing.observation.status, 'not-found');
    assert.equal(missing.observation.value.reason, 'unknown');
});

test('only the semantic-goal projection enters retrieval', () => {
    assert.deepEqual(readFactualQuery(cases[0][0]), {attribute: 'capital', entity: 'new zealand'});
    assert.equal(readFactualQuery('What is the capital of France?'), null);
    assert.equal(readFactualQuery('@g semantic-goal.query concept="capital" possessor="France" location="Europe"'), null);
    assert.equal(readFactualQuery('@g semantic-goal.query concept="capital" possessor="France"\n@other semantic-goal.query concept="population" possessor="Italy"'), null);
});
