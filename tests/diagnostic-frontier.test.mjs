import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnoseRequest, validateDiagnostics } from '../lib/diagnostics.mjs';
import { createThinkingSession } from '../lib/thinking-session.mjs';
import { buildToolCatalog } from '../tools/default/catalog.mjs';
import { semanticTool } from '../tools/default/semantic-tool.mjs';
import { field, result } from '../tools/default/reasoning-common.mjs';

const input = '@g semantic-goal.task concept="find.inventory-location" agent=assistant source="depot" topic="crate"';
const ports = [field('item', 'string'), field('scope', 'string')];
const parameters = { item: 'item', scope: 'scope' };
const target = { concept: 'verified-location', parameters, fields: { item: 'string', scope: 'string', location: 'string' }, outputs: { location: 'location' } };
const index = { concept: 'inventory-index', parameters, fields: { item: 'string', scope: 'string', key: 'string' }, outputs: { key: 'key' } };
const observed = (spec, args, role, value) => result({ [role]: value }, 'Recorded by the inventory.', {
    facts: [{ concept: spec.concept, scope: args.scope, item: args.item, [role]: value }],
});

function setup(mode, provider = 'inventory.resolve') {
    const executed = [];
    const bind = (name, spec, args, run) => semanticTool({
        name, description: 'Read the scoped inventory.', kind: 'read',
        family: 'knowledge', parameterOnly: true, nativeParameters: true,
        continueOnMiss: true, inputFields: [], parameters: args,
        outputs: Object.keys(spec.outputs).map(role => field(role, 'string')),
        observedFacts: [spec],
        run: async (scope, context) => {
            executed.push(name);
            return run(scope, context);
        },
    });
    const effect = mode === 'unbound' ? {
        ...target, parameters: { ...parameters, key: 'key' }, fields: { ...target.fields, key: 'string' },
    } : target;
    const lookup = bind(provider, effect, ['compose', 'bridge', 'unbound'].includes(mode) ? [...ports, field('key', 'string')] : ports, (args, context) =>
        mode === 'miss' ? result({}, 'No inventory record.', { status: 'not-found' }) :
            observed(target, args, 'location', context.locations[args.key]));
    const discovery = bind('inventory.inspect', index, ports, (args, context) => observed(index, args, 'key', context.key));
    const template = buildToolCatalog([lookup, discovery]);
    const id = provider.replaceAll('.', '_');
    const catalogText = template.catalogText + `
@intent goal.intent concept="find.inventory-location" description="Locate one inventory record."
@want kb.pattern concept="verified-location" ${mode === 'absent' ? 'polarity=negative ' : ''}item=?topic scope=?source
@goal goal.want intent=$intent order=1 pattern=$want
` + (['compose', 'bridge'].includes(mode) ? `
@entry kb.pattern concept="inventory-index" ${mode === 'bridge' ? 'polarity=negative ' : ''}item=?item scope=?scope key=?key
@needs-entry tool.need tool=$tool_${id} order=1 pattern=$entry
@obligation kb.pattern concept="verified-location" item=?item scope="depot"
@discovery kb.pattern concept="inventory-index" item=?item scope="depot"
@inspect investigation.spec obligation=$obligation discovery=$discovery role="location"
` : '') + (mode === 'forbidden' ? `
@forbid policy.forbid tool=$tool_${id}
` : '');
    return { definitions: [lookup, discovery], compiled: { ...template, catalogText }, executed };
}

test('diagnostics distinguish catalogue scope, unbound ports, scoped misses, and projection', async () => {
    for (const [mode, category] of [
        ['absent', 'missing-compatible-capability'], ['unbound', 'missing-grounded-input'],
        ['bridge', 'missing-compatible-capability'], ['forbidden', undefined], ['miss', 'scoped-source-miss'],
    ]) {
        const fixture = setup(mode);
        const reply = await createThinkingSession(fixture).submit({ requestText: input });
        const diagnostic = reply.result.diagnosis;
        assert.equal(diagnostic.coverage.goal.concept, target.concept);
        assert.equal(diagnostic.coverage.declarations, mode === 'absent' ? 0 : 1);
        assert.equal(diagnostic.issues.some(issue => issue.category === 'missing-compatible-capability'&&
            issue.pattern?.concept===target.concept),mode==='absent');
        assert.ok(diagnostic.issues.some(issue => issue.category === category), JSON.stringify(diagnostic.issues));
        assert.deepEqual(validateDiagnostics(diagnostic.diagnosticText), []);
        if (mode === 'bridge') {
            const bridge = diagnostic.issues.find(issue => issue.category===category&&issue.pattern?.concept===index.concept);
            assert.equal(bridge.pattern.concept, index.concept);
            assert.equal(bridge.pattern.scope, 'depot');
        }
        if (mode === 'miss') {
            const miss = diagnostic.issues.find(issue => issue.category === category);
            assert.equal(miss.scope.scope, 'depot');
            assert.equal(miss.scope.item, 'crate');
            assert.equal(miss.operation, reply.result.calls[0].operation);
        }
    }
    const capped = await createThinkingSession({ ...setup('miss'), runOptions: { limits: { maxSteps: 1 } } })
        .submit({ requestText: input });
    assert.equal(capped.status, 'budget');
    assert.ok(capped.result.diagnosis.issues.some(issue =>
        issue.category === 'scoped-source-miss' && issue.operation === capped.result.calls[0].operation));
    const { compiled: { catalogText } } = setup('compose');
    const unprojected = '@g semantic-goal.query concept="unknown-kind" topic="crate"';
    const projection = diagnoseRequest({ catalogText, requestText: unprojected });
    assert.equal(projection.requestText, unprojected);
    assert.equal(projection.issues[0].category, 'unsupported-semantic-projection');
    const malformed = diagnoseRequest({ catalogText, requestText: unprojected + ' nonexistent="lost"' });
    assert.equal(malformed.issues[0].kind, 'invalid_schema');
    assert.equal(malformed.issues[0].category, undefined);
    const bounded = diagnoseRequest({ catalogText, requestText: input, limits: { maxExpansions: 1 }, probeInvestigation: true });
    assert.equal(bounded.complete, false);
    assert.deepEqual(bounded.investigations, []);
});

test('a bounded investigation probe keeps the root and never calls tools', () => {
    const { compiled: { catalogText }, executed } = setup('unbound');
    const declaration = `
@obligation kb.pattern concept="verified-location" item=?item scope="depot"
@discovery kb.pattern concept="inventory-index" item=?item scope="depot"
@inspect investigation.spec obligation=$obligation discovery=$discovery role="location"
`;
    const options = { catalogText: catalogText + declaration, requestText: input };
    assert.deepEqual(diagnoseRequest(options).investigations, []);
    const diagnostic = diagnoseRequest({ ...options, probeInvestigation: true });
    assert.equal(diagnostic.status, 'blocked');
    assert.equal(diagnostic.requestText, input);
    assert.deepEqual(executed, []);
    const [next] = diagnostic.investigations;
    assert.equal(diagnostic.probeStatus, 'feasible-with-supplied-context');
    assert.equal(next.status, diagnostic.probeStatus);
    const constrained = diagnoseRequest({
        ...options,
        contextText: '@cost semantic-goal.preference concept="execution" property="max-cost" quantity=0',
        probeInvestigation: true,
    });
    assert.equal(constrained.probeStatus, 'bounded-unknown');
    assert.equal(constrained.complete, false);
    assert.deepEqual(constrained.investigations, []);
    assert.equal(next.obligation.concept, target.concept);
    assert.equal(next.demand.concept, index.concept);
    assert.equal(next.demand.item, 'crate');
    assert.ok(next.proof);
    assert.deepEqual(validateDiagnostics(diagnostic.diagnosticText), []);
});

test('independent provider substitution and a changed observed bridge change the same native goal', async () => {
    for (const [provider, key, location] of [
        ['inventory.resolve', 'A', 'shelf west'], ['warehouse.substitute', 'B', 'shelf east'],
    ]) {
        const fixture = setup('compose', provider);
        const reply = await createThinkingSession({ ...fixture, context: { key, locations: { [key]: location } } })
            .submit({ requestText: input });
        assert.equal(reply.status, 'solved', reply.cnlText);
        assert.equal(reply.result.facts.find(f => f.concept === target.concept).location, location);
        assert.ok(fixture.executed.includes(provider) && fixture.executed.includes('inventory.inspect'));
    }
});
