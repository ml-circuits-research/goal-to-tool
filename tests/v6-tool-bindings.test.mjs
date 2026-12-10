import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCatalog } from '../lib/contracts.mjs';
import { loadToolBindings, createBoundInvoker, inspectToolBindings } from '../tools/tool-bindings.mjs';
import { createNodeCommand, loadNodeFunctions } from '../tools/tool-bindings-node.mjs';
import { parseNativeObservation, makeNativeObservation } from '../lib/native-facts.mjs';
import { makeObservation } from '../lib/observations.mjs';
import { unboxData } from '../lib/terms.mjs';
import { runToolBindingsDemo } from '../scripts/tool-bindings-demo.mjs';

const baseCatalog = ({ definitions = '', datatype = 'integer', optional = '', extraOutcomes = '', kind = 'pure' } = {}) => `
${definitions}
@fact fact.spec concept="measurement" mode="receipt"
@owner fact.slot fact=$fact role="theme" datatype="string" required=true
@value fact.slot fact=$fact role="quantity" datatype="${datatype}" required=true
${optional}
@measure tool.spec name="measure" handler="measure" kind="${kind}" cost=1 retries=0 idempotent=true
@input tool.param tool=$measure name="owner" variable=?owner datatype="string" required=true
@output tool.output tool=$measure name="value" variable=?value datatype="${datatype}"
@result kb.pattern concept="measurement" theme=?owner quantity=?value
@provide tool.provide tool=$measure pattern=$result
@ok tool.outcome tool=$measure name="ok" action="continue" applied="none"
@observe tool.observe outcome=$ok pattern=$result required=true
${extraOutcomes}
`;
const baseBindings = ({ argRows = '@argument binding.arg binding=$binding order=1 source="argument" name="owner"', outcome = 'always=true', value = 'source="result" path="/value"', fields = '', additional = '' } = {}) => `
@binding binding.spec tool="measure" target="measureNative" transport="function" result="project"
${argRows}
@ok binding.outcome binding=$binding name="ok" source="return" ${outcome}
@fact binding.fact outcome=$ok concept="measurement"
@owner binding.field fact=$fact role="theme" source="argument" name="owner"
@value binding.field fact=$fact role="quantity" ${value}
${fields}
${additional}
`;
function setup(implementation, { catalogText = baseCatalog(), bindingText = baseBindings(), limits } = {}) {
  const catalog = loadCatalog(catalogText);
  const invoke = createBoundInvoker({ catalog, bindingText, functions: { measureNative: implementation }, limits });
  const call = { tool: catalog.tools[0], operation: 'op-1', args: { owner: 'sensor-A' }, argv: [] };
  return { catalog, invoke, call };
}
const observed = (source, catalog) => parseNativeObservation(source, { catalog });

test('ordinary JS functions and a real CLI compose into a three-call service quotation', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sop-bindings-'));
  try {
    const { result, inspection } = await runToolBindingsDemo(directory);
    assert.equal(inspection.status, 'ready');
    assert.equal(inspection.ready, 5);
    assert.equal(result.status, 'solved');
    assert.deepEqual(result.calls.map(call => call.tool), ['service.calculate', 'budget.compare', 'quote.render']);
    const quote = result.facts.find(fact => fact.concept === 'quote-report');
    assert.equal(quote.cents, 13813);
    assert.equal(quote.withinBudget, true);
    assert.equal(quote.text, 'The service estimate for FAN-63 is 13813 euro-cents. The estimate is within the declared budget.');
    assert.deepEqual(result.calls.at(-1).argv, ['FAN-63', '13813', 'true']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('binding preflight identifies missing descriptions and missing registered implementations', () => {
  const catalog = loadCatalog(baseCatalog()), bindingText = baseBindings();
  const unknownTarget = inspectToolBindings({ catalog, bindingText });
  assert.equal(unknownTarget.issues[0].code, 'missing_target');
  assert.match(unknownTarget.text, /binding.issue/);
  const unknownBinding = inspectToolBindings({ catalog, bindingText: '' });
  assert.equal(unknownBinding.issues[0].code, 'missing_binding');
  const unavailable = createBoundInvoker({ catalog, bindingText });
  assert.equal(unavailable.availability[0].available, false);
  assert.equal(unavailable.availability[0].reason, 'missing_target');
  assert.equal(unavailable.catalogSource, catalog.source);
  assert.throws(() => { unavailable.availability[0].available = true; }, TypeError);
  assert.throws(() => { unavailable.catalogSource = 'changed'; }, TypeError);
  const forged = { count: 0 };
  assert.throws(() => createBoundInvoker({ catalog, bindings: forged }), /loaded against this exact catalog/);
});

test('closed binding schemas reject ambiguous metadata and missing required mappings before execution', () => {
  const catalog = loadCatalog(baseCatalog());
  const cases = [
    baseBindings().replace('source="argument" name="owner"', 'source="argument" name="missing"'),
    baseBindings().replace('order=1', 'order=2'),
    baseBindings().replace('path="/value"', 'path="/~invalid"'),
    baseBindings().replace('source="return" always=true', 'source="return" always=true equals=1'),
    baseBindings().replace('role="quantity"', 'role="quantity" optional=true'),
    baseBindings().replace('@value binding.field fact=$fact role="quantity" source="result" path="/value"', ''),
    baseBindings().replace('target="measureNative"', 'target="measureNative" unknown="ignored"'),
    baseBindings() + '@orphan binding.field fact=$absent role="theme" source="literal" value="x"\n',
  ];
  for (const source of cases) assert.throws(() => loadToolBindings(source, { catalog }));
});

test('missing or incorrectly typed output is rejected instead of becoming successful evidence', async () => {
  for (const output of [{}, { value: 'not-an-integer' }, { value: Infinity }]) {
    const { invoke, call } = setup(() => output);
    await assert.rejects(invoke(call));
  }
  const { invoke, call } = setup(() => ({ value: 8 }));
  await assert.rejects(invoke({ ...call, args: { owner: 'sensor-A', undeclared: 1 } }), /Unknown invocation parameter/);
  await assert.rejects(invoke({ ...call, args: { owner: 12 } }), /datatype/);
});

test('explicit null and optional missing properties preserve declared structural meanings', async () => {
  const catalogText = baseCatalog({
    definitions: '@maybe type.spec name="MaybeInteger" kind="union"\n@some type.option of=$maybe datatype="integer"\n@none type.option of=$maybe datatype="null"',
    datatype: 'MaybeInteger', optional: '@note fact.slot fact=$fact role="name" datatype="string" required=false',
  });
  const bindingText = baseBindings({ value: 'source="result" path="/value"', fields: '@note binding.field fact=$fact role="name" source="result" path="/note" optional=true' });
  const { catalog, invoke, call } = setup(() => ({ value: null }), { catalogText, bindingText });
  const observation = observed(await invoke(call), catalog);
  assert.equal(observation.facts[0].quantity, null);
  assert.equal(Object.hasOwn(observation.facts[0], 'name'), false);
});

test('record and list results remain opaque structured data, including marker-like keys', async () => {
  const catalogText = baseCatalog({
    definitions: '@record type.spec name="Entry" kind="record" closed=true\n@label type.field of=$record name="name" datatype="string" required=true\n@literal type.field of=$record name="$var" datatype="string" required=true\n@list type.spec name="Entries" kind="list" item="Entry" maximum=8', datatype: 'Entries',
  });
  const payload = [{ name: 'A', $var: 'literal-data' }, { name: 'B', $var: 'still-data' }];
  const { catalog, invoke, call } = setup(() => ({ payload }), { catalogText, bindingText: baseBindings({ value: 'source="result" path="/payload"' }) });
  const observation = observed(await invoke(call), catalog);
  assert.deepEqual(unboxData(observation.facts[0].quantity), payload);
});

test('repeated returned rows project to independently checked row-scoped output facts', async () => {
  const catalog = loadCatalog(`
@fact fact.spec concept="row" mode="receipt"
@name fact.slot fact=$fact role="name" datatype="string" required=true
@value fact.slot fact=$fact role="quantity" datatype="integer" required=true
@tool tool.spec name="list" handler="list" kind="read" cost=1 retries=0 idempotent=true
@name_out tool.output tool=$tool name="name" variable=?name datatype="string" scope="row"
@value_out tool.output tool=$tool name="value" variable=?value datatype="integer" scope="row"
@row kb.pattern concept="row" name=?name quantity=?value
@provides tool.provide tool=$tool pattern=$row
@ok tool.outcome tool=$tool name="ok" action="continue" applied="none"
@observes tool.observe outcome=$ok pattern=$row required=false
`);
  const bindingText = `
@b binding.spec tool="list" target="listRows" transport="function" result="project"
@ok binding.outcome binding=$b name="ok" source="return" always=true
@f binding.fact outcome=$ok concept="row" each="/items"
@name binding.field fact=$f role="name" source="row" path="/label"
@count binding.field fact=$f role="quantity" source="row" path="/totals/0" codec="integer"
`;
  const invoke = createBoundInvoker({ catalog, bindingText, functions: { listRows: () => ({ items: [{ label: 'A', totals: [' 12 '] }, { label: 'B', totals: [13] }] }) } });
  const call = { tool: catalog.tools[0], operation: 'rows', args: {}, argv: [] };
  assert.deepEqual(observed(await invoke(call), catalog).facts.map(row => [row.name, row.quantity]), [['A', 12], ['B', 13]]);
  const limited = createBoundInvoker({ catalog, bindingText, functions: { listRows: () => ({ items: [{ label: 'A', totals: [1] }, { label: 'B', totals: [2] }] }) }, limits: { maxFacts: 1 } });
  await assert.rejects(limited(call), /fact budget/);
});

test('known error codes may be mapped; unclassified exceptions and blanket error success are rejected', async () => {
  const catalogText = baseCatalog({ extraOutcomes: '@missing tool.outcome tool=$measure name="missing" action="stop" applied="none"', kind: 'read' });
  const bindingText = baseBindings({ additional: '@missing binding.outcome binding=$binding name="missing" source="throw" path="/code" equals="NOT_FOUND"' });
  const known = Object.assign(new Error('not present'), { code: 'NOT_FOUND' });
  const { invoke, call, catalog } = setup(() => { throw known; }, { catalogText, bindingText });
  assert.equal(observed(await invoke(call), catalog).outcome, 'missing');
  const unknown = new Error('connection lost');
  const failed = setup(() => { throw unknown; }, { catalogText, bindingText });
  await assert.rejects(failed.invoke(failed.call), error => error === unknown);
  assert.throws(() => loadToolBindings(bindingText.replace('path="/code" equals="NOT_FOUND"', 'always=true'), { catalog }), /explicit equality selector/);
});

test('multiple matching outcome selectors are reported, never resolved by row order', async () => {
  const extraOutcomes = '@other tool.outcome tool=$measure name="other" action="stop" applied="none"';
  const bindingText = baseBindings({ outcome: 'path="/status" equals="ok"', additional: '@other binding.outcome binding=$binding name="other" source="return" path="/allowed" equals=true' });
  const { invoke, call, catalog } = setup(() => ({ status: 'ok', allowed: true, value: 4 }), { catalogText: baseCatalog({ extraOutcomes }), bindingText });
  await assert.rejects(invoke(call), /multiple outcome selectors/);
  assert.throws(() => loadToolBindings(bindingText.replace('path="/allowed" equals=true', 'path="/status" equals="ok"'), { catalog }), /Duplicate outcome/);
  assert.throws(() => loadToolBindings(baseBindings({ value: 'source="literal" value="wrong-type"' }), { catalog }), /literal projection/);
});

test('call identity and cancellation reach ordinary async functions; late return cannot create evidence', async () => {
  const controller = new AbortController();
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  const bindingText = baseBindings({ argRows: '@arg1 binding.arg binding=$binding order=1 source="arguments"\n@arg2 binding.arg binding=$binding order=2 source="context"' });
  const { invoke, call } = setup(async (args, context) => {
    assert.equal(args.owner, 'sensor-A');
    assert.equal(context.operation, 'op-1');
    assert.equal(context.signal, controller.signal);
    started();
    await pending;
    return { value: 1 };
  }, { bindingText });
  const result = invoke({ ...call, signal: controller.signal });
  await ready;
  controller.abort(); release();
  await assert.rejects(result, error => error.code === 'execution_cancelled');
  let calls = 0;
  const preCancelled = setup(() => { calls++; return { value: 1 }; });
  await assert.rejects(preCancelled.invoke({ ...preCancelled.call, signal: controller.signal }), /cancelled/);
  assert.equal(calls, 0);
});

test('input projections use original arguments even when an ordinary function mutates its own copy', async () => {
  const { invoke, call, catalog } = setup(args => { assert.equal(args.hasOwnProperty('owner'), true); args.owner = 'mutated'; return { value: 9 }; }, { bindingText: baseBindings({ argRows: '@arg binding.arg binding=$binding order=1 source="arguments"' }) });
  assert.equal(observed(await invoke(call), catalog).facts[0].theme, 'sensor-A');
  assert.equal(call.args.owner, 'sensor-A');
});

test('projection guards reject accessors, cycles, sparse lists and excessive data without executing getters', async () => {
  let getters = 0;
  const accessor = Object.defineProperty({}, 'value', { enumerable: true, get() { getters++; return 1; } });
  const cycle = {}; cycle.self = cycle;
  for (const output of [accessor, cycle, { value: 1, rows: new Array(5) }]) {
    const { invoke, call } = setup(() => output);
    await assert.rejects(invoke(call));
  }
  assert.equal(getters, 0);
  const limited = setup(() => ({ value: 1, extra: '123456789' }), { limits: { maxTextBytes: 8 } });
  await assert.rejects(limited.invoke(limited.call), /budget/);
});

test('own constructor and __proto__ data are valid paths without prototype traversal', async () => {
  const output = Object.fromEntries([['constructor', { value: 11 }], ['__proto__', { value: 12 }]]);
  for (const path of ['/constructor/value', '/__proto__/value']) {
    const { invoke, call, catalog } = setup(() => output, { bindingText: baseBindings({ value: 'source="result" path="' + path + '"' }) });
    const value = observed(await invoke(call), catalog).facts[0].quantity;
    assert.equal(value, path.startsWith('/constructor') ? 11 : 12);
  }
  const { invoke, call } = setup(() => ({ value: 1 }), { bindingText: baseBindings({ value: 'source="result" path="/toString"' }) });
  await assert.rejects(invoke(call), /missing required/);
});

test('SOP passthrough adapters validate both transports and reject forged identity or footprint', async () => {
  const catalog = loadCatalog(baseCatalog());
  const bindingText = '@adapter binding.spec tool="measure" target="registered" transport="adapter" result="sop"\n';
  const call = { tool: catalog.tools[0], operation: 'op-1', args: { owner: 'sensor-A' }, argv: [] };
  for (const make of [makeNativeObservation, makeObservation]) {
    const invoke = createBoundInvoker({ catalog, bindingText, adapters: { registered: invocation => make({ operation: invocation.operation, tool: invocation.tool.name, outcome: 'ok', facts: [{ concept: 'measurement', theme: invocation.args.owner, quantity: 7 }] }) } });
    const source = await invoke(call);
    assert.match(source, /quantity=7/);
  }
  for (const operation of ['another-op', 'op-1']) {
    const invoke = createBoundInvoker({ catalog, bindingText, adapters: { registered: () => makeNativeObservation({ operation, tool: 'measure', outcome: 'ok', facts: [{ concept: 'measurement', theme: 'another-owner', quantity: 7 }] }) } });
    await assert.rejects(invoke(call));
  }
});

test('command adapter passes literal argv without shell expansion and respects output/cancellation bounds', async () => {
  const target = createNodeCommand({ executable: process.execPath, baseArgs: ['-e', 'process.stdout.write(process.argv[1])'] });
  const literal = 'hello; $(printf no) `printf no` & tail';
  const result = await target([literal]);
  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, literal);
  const overflow = createNodeCommand({ executable: process.execPath, baseArgs: ['-e', 'process.stdout.write("abcdefgh")'], maxOutputBytes: 4 });
  await assert.rejects(overflow([]), error => error.code === 'binding_command_budget');
  const wait = createNodeCommand({ executable: process.execPath, baseArgs: ['-e', 'setInterval(()=>{},1000)'] });
  const controller = new AbortController();
  const promise = wait([], { signal: controller.signal });
  controller.abort();
  await assert.rejects(promise, error => error.code === 'execution_cancelled');
});

test('command argv is checked against the semantic contract; registered modules are explicit', async () => {
  const catalog = loadCatalog(await readFile(new URL('../examples/tool-bindings/catalog.sop', import.meta.url), 'utf8'));
  const source = `@quote binding.spec tool="quote.render" target="quote-cli" transport="command" result="project"
@ok binding.outcome binding=$quote name="ok" source="return" path="/exitCode" equals=0
@fact binding.fact outcome=$ok concept="quote-report"
@id binding.field fact=$fact role="equipmentId" source="argument" name="equipmentId"
@cents binding.field fact=$fact role="cents" source="argument" name="cents"
@within binding.field fact=$fact role="withinBudget" source="argument" name="withinBudget"
@text binding.field fact=$fact role="text" source="result" path="/stdout"
`;
  let called = false;
  const invoke = createBoundInvoker({ catalog, bindingText: source, commands: { 'quote-cli': async () => { called = true; return { exitCode: 2 }; } } });
  const call = { tool: catalog.tools.find(tool => tool.name === 'quote.render'), operation: 'q', args: { equipmentId: 'FAN-63', cents: 1, withinBudget: true }, argv: ['unexpected'] };
  await assert.rejects(invoke(call), /argv differs/);
  assert.equal(called, false);
  await assert.rejects(invoke({ ...call, argv: ['FAN-63', '1', 'true'] }), /no declared outcome selector/);
  await assert.rejects(loadNodeFunctions([{ target: 'x', module: 'https://example.invalid/code.mjs', export: 'x' }]), /local file URL/);
  await assert.rejects(loadNodeFunctions([{ target: 'x', module: new URL('../examples/tool-bindings/maintenance-tools.mjs', import.meta.url), export: 'missing' }]), /not a function/);
});
