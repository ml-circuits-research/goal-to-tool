import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgent } from '../lib/engine.mjs';
import { createMemoryJournal, decodeCheckpoint } from '../lib/checkpoint.mjs';
import { makeNativeObservation } from '../lib/native-facts.mjs';
import { createRemoteFactStore, encodeStorePacket, decodeStorePacket } from '../knowledge/fact-store.mjs';

function catalog(kind) {
    return `
@done fact.spec concept="done" mode="receipt"
@done_id fact.slot fact=$done role="theme" datatype="string" required=true
@finish goal.intent concept="finish"
@wanted kb.pattern concept="done" theme=?theme
@want goal.want intent=$finish order=1 pattern=$wanted
@run tool.spec name="job.run" handler="job.run" kind="${kind}" cost=1 retries=0 idempotent=${kind === 'write' ? 'false' : 'true'}
@item tool.param tool=$run name="item" variable=?item datatype="string" required=true
@result kb.pattern concept="done" theme=?item
@provide tool.provide tool=$run pattern=$result
@ok tool.outcome tool=$run name="ok" action="continue" applied="${kind === 'write' ? 'yes' : 'none'}"
@observe tool.observe outcome=$ok pattern=$result required=true
`;
}
const requestText = '@t semantic-goal.task concept="finish" agent=assistant theme="item-1"\n';

test('host timeout bounds an asynchronous read; the late response is not integrated', async () => {
    let release, invocation;
    const result = await runAgent({ catalogText: catalog('read'), requestText, limits: { callTimeoutMs: 15 }, invoke: call => {
        invocation = call;
        return new Promise(resolve => { release = resolve; });
    } });
    assert.equal(result.status, 'timeout', result.detail);
    assert.equal(invocation.signal.aborted, true);
    assert.equal(result.observations.length, 0);
    release(makeNativeObservation({ operation: invocation.operation, tool: invocation.tool.name, outcome: 'ok', facts: [{ concept: 'done', theme: 'item-1' }] }));
    await Promise.resolve();
    assert.equal(result.observations.length, 0);
    assert.equal(result.facts.some(fact => fact.concept === 'done'), false);
});

test('write timeout preserves the original operation and never treats cancellation as no effect', async () => {
    const journal = createMemoryJournal();
    let effects = 0;
    const options = { catalogText: catalog('write'), requestText, journal, executionId: 'write_deadline', limits: { callTimeoutMs: 15 }, invoke: () => {
        effects++;
        return new Promise(() => {});
    } };
    const first = await runAgent(options);
    assert.equal(first.status, 'needs_observation', first.detail);
    const saved = await decodeCheckpoint((await journal.load('write_deadline')).text);
    assert.equal(saved.snapshot.pending.operation, 'write_deadline_operation_1');
    const second = await runAgent(options);
    assert.equal(second.status, 'needs_observation', second.detail);
    assert.equal(effects, 1, 'A non-idempotent write with an unknown effect must not be repeated');
});

test('cancellation before the run dispatches no tool; cancellation of a pending read reaches its adapter', async () => {
    const before = new AbortController();
    before.abort();
    let calls = 0;
    const stopped = await runAgent({ catalogText: catalog('read'), requestText, signal: before.signal, invoke: () => { calls++; } });
    assert.equal(stopped.status, 'cancelled');
    assert.equal(calls, 0);
    const during = new AbortController();
    let observed;
    const running = await runAgent({ catalogText: catalog('read'), requestText, signal: during.signal, invoke: ({ signal }) => {
        observed = signal;
        queueMicrotask(() => during.abort());
        return new Promise(() => {});
    } });
    assert.equal(running.status, 'cancelled', running.detail);
    assert.equal(observed.aborted, true);
});

test('semantic-goal duration accepts units and cannot exceed the host timeout cap', async () => {
    const text = '@t semantic-goal.task concept="finish" agent=assistant theme="item-1" given=$deadline\n@deadline semantic-goal.preference concept="execution" property="call-timeout" quantity=1 unit="day"\n';
    const run = await runAgent({ catalogText: catalog('read'), requestText: text, limits: { callTimeoutMs: 15 }, invoke: () => new Promise(() => {}) });
    assert.equal(run.status, 'timeout', run.detail);
    assert.match(run.detail, /15 ms/);
});

test('remote query forwards AbortSignal to fetch without serializing it into SOP', async () => {
    const controller = new AbortController();
    const store = createRemoteFactStore({ url: 'http://local.test', fetch: async (url, options) => {
        assert.equal(options.signal, controller.signal);
        const packet = decodeStorePacket(options.body);
        assert.equal(packet.payload.options.maxExamined, 9);
        assert.equal(Object.hasOwn(packet.payload.options, 'signal'), false);
        return { ok: true, text: async () => encodeStorePacket('query', { records: [] }, 'ok') };
    } });
    assert.deepEqual(await store.query({ concept: 'done' }, { signal: controller.signal, maxExamined: 9 }), { records: [] });
});
