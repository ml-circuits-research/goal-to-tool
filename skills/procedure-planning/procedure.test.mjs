import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {createProcedureWorkspace, procedureTools} from './index.mjs';
import {readPinnedProcedureSources} from './node-source.mjs';
import {groundSeatingProcedure} from './seating-profile.mjs';

let source;
try {
    if (!process.env.PROCEDURE_WORDS) await access(new URL('../../../soplang-words-lib/src/index.mjs', import.meta.url));
    if (!process.env.PROCEDURE_WORLDS) await access(new URL('../../../sop-knowledge-worlds/docs/worlds/index.json', import.meta.url));
    source = await readPinnedProcedureSources();
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
}
const options = source ? {} : {skip:'Pinned sibling world and words checkouts are needed for this integration test'};
const worldName = 'w.seating';
const setTable = number => ({act:'make', roles:{kind:'table setting', ...(number !== undefined && {number})}});
function fixture(procedures = source.compiled) {
    const workspace = createProcedureWorkspace({World:source.library.World, worldName,
        schemaText:source.worlds.get(worldName).text, procedures});
    const session = createThinkingSession({definitions:procedureTools, context:{procedureWorkspace:workspace}});
    return {workspace,session};
}
async function execute(cursor, session) {
    let request;
    while ((request = cursor.next())) await cursor.observe(await session.submit({requestText:request.requestText}));
    return cursor.outcome();
}

test('published declaration is audited and numbered local records bind real prior tool IDs', options, async () => {
    assert.equal(source.definitions.length, 29);
    assert.equal(source.compiled.size, 1);
    assert.equal(source.rejected.length, 28);
    const {workspace,session} = fixture();
    for (const size of [2, undefined, 14]) {
        const cursor = workspace.start(setTable(size));
        const count = size ?? 4;
        const before = workspace.snapshot().length;
        const first = cursor.next();
        cursor.observe(await session.submit({requestText:first.requestText}));
        // A half-finished procedure is not visible to other turns.
        assert.equal(workspace.snapshot().length, before);
        assert.equal(workspace.start(setTable(3)).reason, 'workspace-busy');
        const outcome = await execute(cursor, session);
        assert.equal(outcome.status, 'completed');
        const [table,...seats] = workspace.snapshot().slice(before);
        assert.equal(outcome.steps.length, count + 1);
        assert.ok(outcome.steps.every(step => step.source.url.includes('k.procedures/shards/tasks.sop#L')));
        assert.equal(outcome.steps[0].value.id, table.id);
        assert.equal(seats.length, count);
        for (const [i,seat] of seats.entries()) {
            assert.deepEqual(seat.attrs.table, ['$' + table.id]);
            assert.deepEqual(seat.attrs.n, [String(i + 1)]);
            assert.equal(outcome.steps[i + 1].input.attributes.table, table.id);
        }
        assert.equal(new Set(outcome.steps.map(step => step.calls[0].operation)).size, count + 1);
    }
});

test('denied, ambiguous and oversized goals cause no accepted operations', options, async () => {
    const {workspace,session} = fixture();
    assert.equal(workspace.start(setTable(41)).reason, 'input-or-budget');
    assert.equal(workspace.start(setTable(0)).reason, 'input-or-budget');
    assert.equal(workspace.start({act:'send',roles:{kind:'email'}}).status, 'unmatched');
    const denied = await session.submitText(cognitiveRequest('procedure.world.make',
        {ticket:'fake',ordinal:1,kind:'w.seating.table',attributes:{name:'fake'}}));
    assert.notEqual(denied.status, 'solved');
    assert.deepEqual(workspace.snapshot(), []);
    const [method] = source.compiled.values();
    const ambiguous = fixture(new Map([['one',method],['two',{...method,name:'also applicable'}]])).workspace;
    assert.equal(ambiguous.start(setTable(2)).status, 'ambiguous');
    assert.deepEqual(ambiguous.snapshot(), []);
});

test('failed postcondition or missing verified operation rolls back the private fork', options, async () => {
    const [method] = source.compiled.values();
    const impossible = {...method, conditions:method.conditions.map(row => ({...row,fact:'absent'}))};
    const {workspace,session} = fixture(new Map([[method.name,impossible]]));
    const outcome = await execute(workspace.start(setTable(3)), session);
    assert.equal(outcome.reason, 'condition-absent');
    assert.equal(outcome.steps.length, 4);
    assert.deepEqual(workspace.snapshot(), []);
    const next = workspace.start(setTable(3));
    next.next();
    assert.equal(next.observe({status:'solved'}).reason, 'unverified-operation');
    assert.deepEqual(workspace.snapshot(), []);
});

test('natural-language gate needs the declared world and a precise count witnessed by the entire goal', () => {
    const goal = '@g semantic-goal.task concept="set" agent=assistant theme=$t location=$q\n' +
        '@t semantic-goal.task concept="table" theme=16\n@q semantic-goal.query concept="plan" property="seating"';
    const worldNames = ['seating plan'];
    const text = 'Set the table for 16 in the seating plan.';
    assert.deepEqual(groundSeatingProcedure(goal, {text,worldNames}), setTable(16));
    for (const wrong of [text + ' Email someone.', 'Do not ' + text, text.replace('16','15'),
        text.replace('seating plan','kitchen'), text.replace('16','7 or 6')])
        assert.equal(groundSeatingProcedure(goal, {text:wrong,worldNames}), null, wrong);
});
