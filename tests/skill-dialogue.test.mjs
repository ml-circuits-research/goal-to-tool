import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { buildToolCatalog, createSkillGrounder, defaultTools, knowledgeTools } from '../tools/index.mjs';
import { createThinkingSession, createValueWriter, emitSemantic, loadCatalog } from '../lib/index.mjs';
import { openSqliteFactStore } from '../knowledge/node.mjs';

const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const definitions = [...defaultTools, ...knowledgeTools];
const compiled = buildToolCatalog(definitions);
const ground = createSkillGrounder({
    definitions,
    catalogText: await read('catalog/default/skills.sop') + await read('knowledge/capability-skills.sop'),
});
const ref = id => ({ $ref: id });
const list = (noun, qualifier) => '@goal semantic-goal.query concept="list" agent=assistant theme=$subject\n' +
    '@subject semantic-goal.query concept="' + noun + '"' + (qualifier ? ' property="' + qualifier + '"' : '') + ' quantity=several\n';

function reasoningRequest(concept, roles, record) {
    const writer = createValueWriter('arguments');
    return emitSemantic([
        { id: ref('goal'), type: 'semantic-goal.task', concept, agent: 'assistant', ...roles, instrument: writer.write(record) },
        ...writer.wires,
    ]);
}

test('held-out semantic-goal dialogue grounds tools, preserves corrections and refuses unsupported modifiers', async () => {
    const knowledgeStore = await openSqliteFactStore({ path: ':memory:', catalog: loadCatalog(compiled.catalogText) });
    try {
        await knowledgeStore.importSop(compiled.knowledgeText, { source: 'verified-benchmark-catalog' });
        const chat = createThinkingSession({
            sessionId: 'heldout_grounding', definitions, compiled, runOptions: { knowledgeStore },
            facts: [{ id: 'heldout_fact', concept: 'location', identity: 'kit', value: { locker: 'east' } }],
            questions: [{ id: 'heldout_q', text: 'Which locker?', datatype: 'string' }],
        });
        async function send(source, tool) {
            const grounded = ground(source);
            assert.equal(grounded.status, 'grounded', source);
            assert.equal(grounded.tool, tool);
            const response = await chat.submitText(grounded.requestText);
            assert.equal(response.status, 'solved', response.cnlText);
            assert.equal(response.observation.tool, tool);
            return response.observation.value;
        }
        assert.equal((await send(list('fact'), 'memory.list-facts')).rows[0].id, 'heldout_fact');
        assert.equal((await send(list('question', 'open'), 'question.list')).rows[0].id, 'heldout_q');
        assert.equal((await send(list('tool'), 'knowledge.list-capabilities')).records.length, 101);
        const observed = await send(list('capability', 'deduction'), 'knowledge.list-capabilities');
        assert.ok(observed.records.length > 1 && observed.records.every(row => row.family === 'deduction' && row.source === 'verified-benchmark-catalog'));
        const history = await send('@g semantic-goal.task concept="recap" agent=assistant theme="conversation"', 'history.summarize');
        assert.equal(history.turns, 4);

        const average = '@g semantic-goal.task concept="compute" agent=assistant theme="average"';
        const missing = ground(average);
        assert.equal(missing.status, 'needs_input');
        assert.deepEqual(missing.missing, ['values']);
        const pending = await chat.submitText(missing.requestText);
        assert.equal(pending.status, 'needs_input');
        assert.ok(pending.question);
        const writer = createValueWriter('answer');
        const answerText = emitSemantic([{ id: ref('reply'), type: 'semantic-goal.answer', concept: 'answer',
            theme: writer.write([1, 4, 13]) }, ...writer.wires]);
        const reply = await chat.submitText(answerText);
        assert.equal(reply.status, 'solved', reply.cnlText);
        assert.equal(reply.observation.value.mean, 6);

        const graph = { nodes: ['shed', 'oak', 'well'], edges: [
            { from: 'shed', to: 'well', weight: 11 },
            { from: 'shed', to: 'oak', weight: 2 }, { from: 'oak', to: 'well', weight: 3 },
        ] };
        const graphRequest = reasoningRequest('find', { theme: ref('path'), source: 'shed', destination: 'well' }, graph);
        const path = await send(graphRequest + '@path semantic-goal.info concept="path" property="shortest"\n', 'graph.shortest-path');
        assert.deepEqual(path.path, ['shed', 'oak', 'well']);
        assert.equal(path.cost, 5);

        const rules = [{ id: 'r1', when: ['has_key'], then: 'door_opens' }];
        const proof = await send(reasoningRequest('deduce', { theme: 'door_opens', source: 'has_key' }, rules), 'logic.horn.backchain');
        assert.equal(proof.supported, true);
        const unproved = await send(reasoningRequest('prove', { theme: 'door_opens', source: 'has_card' }, rules), 'logic.horn.backchain');
        assert.equal(unproved.supported, false);
        assert.deepEqual(unproved.proof, []);

        const calls = chat.registered.calls.length;
        assert.equal(ground(list('fact').replace('quantity=several', 'quantity=3')).status, 'unmatched');
        assert.equal(ground('@g semantic-goal.task concept="list" polarity=negative agent=assistant theme="fact"').status, 'unmatched');
        assert.equal(ground('@g semantic-goal.task concept="launch" agent=assistant theme="tool"').status, 'unmatched');
        assert.equal(chat.registered.calls.length, calls);
    } finally {
        await knowledgeStore.close();
    }
});

