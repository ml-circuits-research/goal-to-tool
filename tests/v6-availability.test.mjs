import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadCatalog } from '../lib/contracts.mjs';
import { runAgent } from '../lib/engine.mjs';
import { createBoundInvoker, inspectToolBindings } from '../tools/tool-bindings.mjs';
import { parseNativeObservation, serializeNativeFacts } from '../lib/native-facts.mjs';
import { unboxData } from '../lib/terms.mjs';
import { checkSemanticGoal } from '../lib/semantic-goal.mjs';
import { availabilityRequest, registerAvailabilityTools } from '../examples/availability/register.mjs';
import { mergeWindows, earliestSlot, renderSlot } from '../examples/availability/source/interval-tools.mjs';
import { runAvailabilityDemo, expectedEarliest } from '../scripts/availability-demo.mjs';

const packageUrl = new URL('../examples/availability/', import.meta.url);
const catalogText = await readFile(new URL('catalog.sop', packageUrl), 'utf8');
const bindingText = await readFile(new URL('bindings.sop', packageUrl), 'utf8');
const catalog = loadCatalog(catalogText);
const request = (windows = [{ begin: 600, finish: 660 }], duration = 30) => availabilityRequest(windows, duration);
async function setup(options) { return registerAvailabilityTools(catalog, options); }
const call = (name, args) => ({ tool: catalog.tools.find(tool => tool.name === name), operation: 'direct-' + name, args, argv: [] });

test('a bounded imported package composes real ordinary functions for four successes and five failures', async () => {
  const demo = await runAvailabilityDemo();
  assert.equal(demo.cases.length, 9);
  assert.equal(demo.inspection.ready, 3);
  assert.equal(demo.imported.imported, 2);
  assert.equal(demo.repeated.imported, 0);
  assert.equal(demo.checked.ok, true);
  const composed = demo.cases.find(item => item.scenario.name === 'composed').run;
  assert.ok(composed.retrievals.some(page => page.records === 1));
  assert.deepEqual(composed.calls.map(item => item.args), [
    { inputWindows: [{ begin: 600, finish: 645 }, { begin: 540, finish: 580 }, { begin: 570, finish: 610 }, { begin: 780, finish: 840 }] },
    { inputWindows: [{ begin: 600, finish: 645 }, { begin: 540, finish: 580 }, { begin: 570, finish: 610 }, { begin: 780, finish: 840 }], windows: [{ begin: 540, finish: 645 }, { begin: 780, finish: 840 }], duration: 90 },
    { inputWindows: [{ begin: 600, finish: 645 }, { begin: 540, finish: 580 }, { begin: 570, finish: 610 }, { begin: 780, finish: 840 }], duration: 90, begin: 540, finish: 630 },
  ]);
  assert.equal(composed.facts.find(fact => fact.concept === 'normalized-availability').minutesTotal, 165);
  assert.match(composed.plans[0].text, /agent.dependency/);
  assert.equal(composed.facts.find(fact => fact.concept === 'availability-answer').text, 'The earliest available slot is from 09:00 to 10:30.');
});

test('the independent integer-grid oracle agrees on unseen permutations, overlaps and continuous-fit boundaries', async () => {
  const { invoke } = await setup();
  const cases = [
    [[{ begin: 740, finish: 800 }, { begin: 680, finish: 705 }, { begin: 700, finish: 760 }], 120],
    [[{ begin: 1400, finish: 1440 }, { begin: 0, finish: 3 }], 40],
    [[{ begin: 5, finish: 6 }], 1],
    [[{ begin: 100, finish: 160 }, { begin: 120, finish: 140 }, { begin: 100, finish: 160 }], 60],
  ];
  for (const [windows, duration] of cases) {
    const requestText = request(windows, duration);
    assert.equal(checkSemanticGoal(requestText).ok, true);
    const run = await runAgent({ catalogText, requestText, invoke });
    assert.equal(run.status, 'solved', run.detail);
    const answer = run.facts.find(fact => fact.concept === 'availability-answer');
    assert.deepEqual({ begin: answer.begin, finish: answer.finish }, expectedEarliest(windows, duration));
  }
});

test('the copied ordinary module preserves inputs, validates all windows, and exposes exact error precedence', () => {
  const windows = [{ begin: 80, finish: 100 }, { begin: 60, finish: 80 }];
  const original = structuredClone(windows);
  assert.deepEqual(mergeWindows(windows), { kind: 'ok', windows: [{ begin: 60, finish: 100 }], minutesTotal: 40 });
  assert.deepEqual(windows, original);
  assert.deepEqual(mergeWindows(null), { kind: 'invalid', reason: 'windows-must-be-list' });
  assert.deepEqual(earliestSlot(null, 0), { kind: 'invalid', reason: 'invalid-duration' });
  assert.deepEqual(earliestSlot([{ begin: 0, finish: 100 }, { begin: 200, finish: 199 }], 10), { kind: 'invalid', reason: 'invalid-window' });
  assert.deepEqual(earliestSlot([], 1), { kind: 'none' });
  assert.equal(renderSlot(0, 1440), 'The earliest available slot is from 00:00 to 24:00.');
});

test('the real selection binding classifies unnormalized windows and integer duration failures', async () => {
  const { invoke } = await setup();
  for (const windows of [
    [{ begin: 200, finish: 240 }, { begin: 10, finish: 40 }],
    [{ begin: 10, finish: 40 }, { begin: 40, finish: 60 }],
    [{ begin: 10, finish: 40 }, { begin: 30, finish: 60 }],
  ]) {
    const source = await invoke(call('availability.choose', { inputWindows: windows, windows, duration: 10 }));
    const observation = parseNativeObservation(source, { catalog });
    assert.equal(observation.outcome, 'windows-not-normalized');
    assert.equal(observation.facts[0].reason, 'windows-not-normalized');
  }
  for (const duration of [-1, 0, 1441]) {
    const windows = [{ begin: 0, finish: 1440 }];
    const source = await invoke(call('availability.choose', { inputWindows: windows, windows, duration }));
    assert.equal(parseNativeObservation(source, { catalog }).outcome, 'invalid-duration');
  }
});

test('the actual RangeError is classified by its own message; unknown exceptions remain transport errors', async () => {
  const { invoke } = await setup();
  const invalid = call('availability.render', { inputWindows: [], duration: 30, begin: 120, finish: 90 });
  const observation = parseNativeObservation(await invoke(invalid), { catalog });
  assert.equal(observation.outcome, 'invalid-slot');
  assert.equal(observation.facts[0].reason, 'invalid-slot');
  const unknown = new RangeError('A distinct unexpected failure');
  const changed = await setup({ replacements: { renderSlot: () => { throw unknown; } } });
  await assert.rejects(changed.invoke(invalid), error => error === unknown);
  const run = await runAgent({ catalogText, requestText: request(), invoke: changed.invoke });
  assert.equal(run.status, 'tool_error');
  assert.equal(run.facts.some(fact => fact.concept === 'availability-answer'), false);
});

test('structural input errors are rejected before any ordinary function is called', async () => {
  let calls = 0;
  const count = fn => (...args) => { calls++; return fn(...args); };
  const { invoke } = await setup({ replacements: { mergeWindows: count(mergeWindows), earliestSlot: count(earliestSlot), renderSlot: count(renderSlot) } });
  for (const [windows, duration] of [
    [null, 30], ['09:00-10:00', 30], [[{ begin: 600 }], 30], [[{ begin: 600.5, finish: 660 }], 30],
    [[{ begin: 600, finish: 660, timezone: 'UTC' }], 30],
  ]) {
    const run = await runAgent({ catalogText, requestText: request(windows, duration), invoke });
    assert.equal(run.status, 'invalid_input', run.detail);
    assert.equal(run.calls.length, 0);
  }
  assert.equal(calls, 0);
  const windows = [{ begin: 10, finish: 40 }];
  assert.throws(() => request(windows, 1.5), /reference-capable semantic role/);
  const fractional = await runAgent({ catalogText, requestText: request(windows).replace('quantity=30', 'quantity=1.5'), invoke });
  assert.equal(fractional.status, 'invalid_input');
  assert.equal(fractional.calls.length, 0);
  await assert.rejects(invoke(call('availability.choose', { inputWindows: windows, windows, duration: 1.5 })), /datatype/);
  assert.equal(calls, 0);
});

test('missing duration, missing imported input, and unavailable normalization stop unsupported calls', async () => {
  const { invoke } = await setup();
  const missingDuration = request().replace(' quantity=30', '');
  const missing = await runAgent({ catalogText, requestText: missingDuration, invoke });
  assert.equal(missing.status, 'needs_input');
  assert.equal(missing.calls.length, 0);
  const missingSource = (await readFile(new URL('requests/composed.sop', packageUrl), 'utf8'))
    .replace(' given=$external', '').replace(/@external[^\n]+\n/, '').replace('meeting-windows', 'unknown-windows');
  const unknown = await runAgent({ catalogText, requestText: missingSource, invoke });
  assert.equal(unknown.status, 'blocked');
  assert.equal(unknown.calls.length, 0);
  const options = { catalog, bindingText, functions: { earliestSlot, renderSlot } };
  assert.equal(inspectToolBindings(options).issues[0].code, 'missing_target');
  const unavailable = await runAgent({ catalogText, requestText: request(), invoke: createBoundInvoker(options) });
  assert.equal(unavailable.status, 'blocked');
  assert.equal(unavailable.calls.length, 0);
});

test('changed windows or duration cannot reuse stale slot or answer evidence', async () => {
  const { invoke } = await setup();
  const windows = [{ begin: 600, finish: 660 }];
  const first = await runAgent({ catalogText, requestText: request(windows, 30), invoke });
  assert.equal(first.status, 'solved');
  const domainContextText = serializeNativeFacts(first.facts, { catalog });
  const repeated = await runAgent({ catalogText, requestText: request(windows, 30), domainContextText, invoke });
  assert.equal(repeated.status, 'solved');
  assert.equal(repeated.calls.length, 0);
  const longer = await runAgent({ catalogText, requestText: request(windows, 45), domainContextText, invoke });
  assert.equal(longer.status, 'solved');
  assert.deepEqual(longer.calls.map(item => item.tool), ['availability.choose', 'availability.render']);
  assert.equal(longer.facts.find(fact => fact.concept === 'availability-answer' && fact.duration === 45).finish, 645);
  const shifted = [{ begin: 720, finish: 780 }];
  const changed = await runAgent({ catalogText, requestText: request(shifted, 30), domainContextText, invoke });
  assert.equal(changed.status, 'solved');
  assert.equal(changed.calls.length, 3);
  const answer = changed.facts.find(fact => fact.concept === 'availability-answer' && fact.begin === 720);
  assert.deepEqual(unboxData(answer.inputWindows), shifted);
  assert.equal(answer.finish, 750);
});

test('malformed or out-of-range returned fields cannot become final answer evidence', async () => {
  for (const result of [{ kind: 'chosen', begin: 600 }, { kind: 'chosen', begin: 600, finish: 1441 }, { kind: 'unrecognized' }]) {
    const { invoke } = await setup({ replacements: { earliestSlot: () => result } });
    const run = await runAgent({ catalogText, requestText: request(), invoke });
    assert.equal(run.status, 'tool_error');
    assert.deepEqual(run.calls.map(item => item.tool), ['availability.merge', 'availability.choose']);
    assert.equal(run.facts.some(fact => fact.concept === 'availability-slot' || fact.concept === 'availability-answer'), false);
  }
});
