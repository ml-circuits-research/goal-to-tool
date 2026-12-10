import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {createThinkingSession} from '../lib/thinking-session.mjs';
import {unboxData} from '../lib/terms.mjs';
import {installIntentRoles} from '../skills/agenda-routing/catalog.mjs';
import {buildToolCatalog, cognitiveRequest} from '../tools/default/catalog.mjs';
import {field, result} from '../tools/default/reasoning-common.mjs';

function label(seed, index) {
    return createHash('sha256').update(seed + '/' + index).digest('hex').slice(0, 10);
}

const goal = 'read.measurement';
const args = {name:'unmarked sample'};
const request = cognitiveRequest(goal, args);
const declaration = '@measure routing.intent name="read.measurement" description="Observe the measurement for the named sample."';

function instrument(name, read) {
    return {
        name, kind:'read', family:'measurement', description:'Read one instrument.',
        inputFields:[field('name', 'string')],
        run: ({name:sample}) => {
            const observed = read(sample);
            return observed === undefined
                ? result({reason:'no-reading'}, 'No reading.', {status:'not-found'})
                : result({measurement:observed}, 'Measured the sample.');
        }
    };
}

async function observe(definitions, roles) {
    const compiled = installIntentRoles(buildToolCatalog(definitions), [declaration, ...roles].join('\n'));
    const session = createThinkingSession({definitions, compiled});
    const turn = await session.submitText(request);
    assert.equal(turn.status, 'solved', turn.result?.detail);
    const accepted = turn.result.facts.filter(fact => fact.concept === 'intent-result');
    assert.equal(accepted.length, 1);
    return {calls:turn.result.calls.map(call => call.handler), fact:accepted[0]};
}

test('the same goal follows provider costs and observations after provider renaming and registration reversal', async () => {
    for (const seed of ['first corpus', 'second corpus']) {
        const names = [0, 1].map(i => 'meter.' + label(seed, i));
        const readings = names.map((_, i) => label('value/' + seed, i));
        const definitions = names.map((name, i) => instrument(name, () => readings[i]));
        for (const preferred of [0, 1]) {
            const roles = names.map((name, i) =>
                '@provider' + i + ' routing.effect intent=$measure tool="' + name + '" cost=' + (i === preferred ? 1 : 7));
            for (const order of [definitions, [...definitions].reverse()]) {
                const answer = await observe(order, roles);
                assert.deepEqual(answer.calls, [names[preferred]]);
                assert.equal(answer.fact.tool, names[preferred]);
                assert.equal(unboxData(answer.fact.value).measurement, readings[preferred]);
            }
        }
    }
});

test('a different observation changes the next action with identical request, policy and tool names', async () => {
    const names = [0, 1].map(i => 'meter.' + label('missing-reading', i));
    const roles = [
        '@first routing.effect intent=$measure tool="' + names[0] + '" cost=1 continue-miss=true',
        '@second routing.effect intent=$measure tool="' + names[1] + '" cost=4 after=$first'
    ];
    const primary = new Map([[args.name, label('first reading', 0)]]);
    const backup = label('replacement reading', 0);
    const definitions = [instrument(names[0], name => primary.get(name)), instrument(names[1], () => backup)];
    const prior = await observe(definitions, roles);
    assert.deepEqual(prior.calls, [names[0]]);
    assert.equal(unboxData(prior.fact.value).measurement, primary.get(args.name));
    primary.delete(args.name);
    const next = await observe(definitions, roles);
    assert.deepEqual(next.calls, names);
    assert.equal(unboxData(next.fact.value).measurement, backup);
});
