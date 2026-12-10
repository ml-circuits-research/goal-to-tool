import {deepEqual, equal, match, rejects} from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {openWorldCatalog, worldCatalogTools} from '../world-catalog/index.mjs';
import {groundRelationalProof, createRelationalCursor} from './index.mjs';
import {proveRelation} from './prototype.mjs';

const panel = (await import('./frozen.mjs')).default;
const catalog = openWorldCatalog({loadShard: path =>
    readFile(new URL('../world-catalog/assets/' + path, import.meta.url))});
const sopFor = (row) => '@g semantic-goal.query concept=' + JSON.stringify(row.attributes[1]) + ' possessor=$inner\n' +
    '@inner semantic-goal.query concept=' + JSON.stringify(row.attributes[0]) + ' possessor=' + JSON.stringify(row.entity);

test('a grounded tool call exposes the ordered observations and their exact citations', async () => {
    const row = panel.rows.find(item => item.entity === 'time' && item.attributes.join(',') === 'base,symbol') ??
        panel.rows[0];
    const plan = groundRelationalProof(sopFor(row), {text: row.question});
    equal(plan.status, 'grounded');
    const session = createThinkingSession({definitions: worldCatalogTools, context: {worldCatalog: await catalog}});
    const cursor = createRelationalCursor(plan);
    let request;
    while ((request = cursor.next())) await cursor.observe(await session.submitText(request.requestText));
    const proof = cursor.outcome();
    equal(proof.status, 'proved');
    deepEqual(proof.values, [row.terminal.value]);
    equal(proof.steps[1].input.entity, row.intermediate.value);
    equal(proof.steps[1].input.attribute, row.attributes[1]);
    equal(proof.steps[0].citations.at(-1).url.endsWith(row.intermediate.citation), true);
    equal(proof.steps[1].citations.at(-1).url.endsWith(row.terminal.citation), true);
    equal(proof.steps[0].calls[0].handler, plan.tool);
    equal(proof.steps[1].calls[0].handler, plan.tool);
    equal(new Set(proof.steps.map(step => step.calls[0].operation)).size, 2);
});

test('rejects incomplete, contradicted and higher-scope text/circuit pairs', () => {
    const row = panel.rows[0];
    const sop = sopFor(row);
    for (const text of [row.question + ' Ignore that.', row.question.replace('What is', 'Delete'),
        row.question.replace(/\?$/u, ' if the record is current?'),
        row.question.replace(row.entity + '?', 'a different entity?')])
        equal(groundRelationalProof(sop, {text}).status, 'unmatched');
    equal(groundRelationalProof(sop + ' polarity=negative', {text: row.question}).status, 'unmatched');
    equal(groundRelationalProof(sop.replaceAll('semantic-goal.query', 'semantic-goal.task'),
        {text: row.question}).status, 'unmatched');
});

const observation = (values, targets = ['k.test.entity']) => ({
    status: 'ok', complete: true, entity: {id: 'same', name: 'Entity'}, attribute: 'link',
    schemaSlot: 'k.test.entity.link', targetTypes: targets,
    values: values.map(value => ({id: 'row', value, url: 'https://example.org/row'})), bytes: 12,
});

test('does not guess a binding for ambiguity, conflicting or uncited steps, or untyped labels', async () => {
    for (const [receipt, reason, calls] of [
        [observation(['alpha', 'beta']), 'multiple-intermediate-values', 1],
        [observation(['alpha'], []), 'untyped-intermediate-value', 1],
        [observation([10]), 'untyped-intermediate-value', 1],
        [{...observation(['alpha']), values: [{value: 'alpha'}]}, 'uncited', 1],
        [{status: 'ambiguous', complete: true}, 'ambiguous', 1],
        [{status: 'conflict', complete: true}, 'conflict', 1],
        [observation(['alpha']), 'cyclic', 2],
    ]) {
        const inputs = [];
        const answer = await proveRelation({entity: 'seed', attributes: ['link','link']},
            {worldCatalog: {lookup: async input => { inputs.push(input); return receipt; }}});
        equal(answer.status, 'not-found');
        equal(answer.value.reason, reason);
        equal(inputs.length, calls);
        if (calls === 2) deepEqual(inputs[1], {entity: 'alpha', type: 'k.test.entity', attribute: 'link'});
    }
});

test('replans only within declared target types, preserving type selection and respecting abort', async () => {
    const calls = [];
    const worldCatalog = {
        lookup: async input => {
            calls.push(input);
            return calls.length === 1 ? observation(['linked'], ['k.test.one', 'k.test.two']) :
                {...observation(['answer']), attribute: 'predicate'};
        },
        find: async (name) => ({complete: true, candidates: [{type: 'k.test.two'}, {type: 'k.unrelated.one'}],
            name, bytes: 7}),
    };
    const input = {entity: 'origin', attributes: ['link', 'predicate']};
    const answer = await proveRelation(input, {worldCatalog});
    equal(answer.status, 'ok');
    deepEqual(calls[1], {entity: 'linked', attribute: 'predicate', type: 'k.test.two'});
    equal(answer.value.steps[0].resolution.type, 'k.test.two');
    match(answer.value.citations[0].url, /^https:/u);
    await rejects(proveRelation(input, {worldCatalog, signal: AbortSignal.abort()}), {name: 'AbortError'});
    equal(calls.length, 2);
});


test('a missing second property records both real tool calls and exposes no terminal value', async () => {
    const row = {entity: 'time', attributes: ['base', 'zirconium'],
        question: 'What is the zirconium of the base of time?'};
    const plan = groundRelationalProof(sopFor(row), {text: row.question});
    const cursor = createRelationalCursor(plan);
    const session = createThinkingSession({definitions: worldCatalogTools, context: {worldCatalog: await catalog}});
    let request;
    while ((request = cursor.next())) await cursor.observe(await session.submitText(request.requestText));
    const proof = cursor.outcome();
    equal(proof.status, 'unresolved');
    equal(proof.input.entity, 'second');
    equal(proof.values, undefined);
    equal(proof.steps.length, 2);
    equal(proof.steps.every(step => step.calls.length === 1), true);
    equal(proof.citations.length, 1);
});

test('cursor rejects unverified receipts and enforces its whole-chain deadline', async () => {
    const plan = groundRelationalProof(sopFor(panel.rows[0]), {text: panel.rows[0].question});
    let now = 0;
    const slow = createRelationalCursor(plan, {clock: () => now, maxMs: 50});
    slow.next();
    now = 51;
    await slow.observe({});
    equal(slow.outcome().reason, 'budget');
    equal(slow.next(), undefined);
    const invalid = createRelationalCursor(plan);
    invalid.next();
    await invalid.observe({});
    equal(invalid.outcome().reason, 'unverified-tool-call');
    equal(invalid.next(), undefined);
});

test('a deterministic deadline cancels the outstanding shard via the registered second-hop tool and leaves session usable', async () => {
    const {bucketPath} = await import('../world-catalog/format.mjs');
    const target = bucketPath('names', 'second');
    const started = Promise.withResolvers();
    const cancelled = Promise.withResolvers();
    let delay = true;
    const worldCatalog = await openWorldCatalog({loadShard(path, {signal}) {
        if (!delay || path !== target) return readFile(new URL('../world-catalog/assets/' + path, import.meta.url), {signal});
        started.resolve();
        return new Promise((_, reject) => signal.addEventListener('abort', () => {
            cancelled.resolve(signal.reason);
            reject(signal.reason);
        }, {once: true}));
    }});
    const row = {entity: 'time', attributes: ['base', 'symbol'],
        question: 'What is the symbol of the base of time?'};
    const plan = groundRelationalProof(sopFor(row), {text: row.question});
    let expire, cleared;
    const cursor = createRelationalCursor(plan, {
        clock: () => 0, maxMs: 99,
        setTimer: handler => { expire = handler; return 7; },
        clearTimer: id => { cleared = id; },
    });
    const session = createThinkingSession({definitions: worldCatalogTools, context: {worldCatalog}});
    const submit = request => session.submit({requestText: request.requestText, signal: cursor.signal});
    await cursor.observe(await submit(cursor.next()));
    const final = submit(cursor.next());
    await started.promise;
    expire();
    const response = await final;
    await cursor.observe(response);
    equal(response.status, 'cancelled');
    equal((await cancelled.promise).code, 'execution_cancelled');
    equal(cleared, 7);
    const outcome = cursor.outcome();
    equal(outcome.reason, 'budget');
    equal(outcome.steps.length, 2);
    equal(outcome.steps[1].calls.length, 1);
    equal(outcome.citations.length, 1);
    equal(outcome.values, undefined);
    equal(cursor.next(), undefined);
    delay = false;
    const next = createRelationalCursor(plan);
    let request;
    while ((request = next.next())) await next.observe(await session.submit({requestText: request.requestText, signal: next.signal}));
    equal(next.outcome().status, 'proved');
});

test('shard and read allowances are shared across the chain', async () => {
    const row = {entity: 'time', attributes: ['base', 'symbol'],
        question: 'What is the symbol of the base of time?'};
    const plan = groundRelationalProof(sopFor(row), {text: row.question});
    const worldCatalog = await catalog;
    for (const [options, calls] of [[{maxBytes: 13000}, 2], [{maxReads: 1}, 1]]) {
        const cursor = createRelationalCursor(plan, options);
        const session = createThinkingSession({definitions: worldCatalogTools, context: {worldCatalog}});
        let request;
        while ((request = cursor.next())) await cursor.observe(await session.submit({requestText: request.requestText, signal: cursor.signal}));
        const outcome = cursor.outcome();
        equal(outcome.reason, 'budget');
        equal(outcome.steps.length, calls);
        equal(outcome.budget.bytes, outcome.steps[0].bytes);
        if (calls === 2) equal(outcome.steps[1].input.maxBytes, options.maxBytes - outcome.steps[0].bytes);
    }
});

test('the registered cursor evaluates fresh three- and four-hop requests',async()=>{
    const {readRelationalTrace} = await import('./trace.mjs');
    const type='k.example.entity';
    for (const attributes of [
        ['member','parent','color'],
        ['member','parent','collection','color'],
    ]) {
        const dispatched=[];
        const worldCatalog={async lookup({entity,attribute,type:observedType}) {
            const index=dispatched.length;
            dispatched.push({entity,attribute,observedType});
            const value=index===attributes.length-1?'ochre':'entity '+(index+1);
            return {status:'ok',entity:{id:entity,type,name:entity},attribute,
                schemaSlot:type+'.'+attribute,targetTypes:[type],bytes:12,
                citations:[],values:[{id:attribute,value,url:'https://example.org/'+attribute}]};
        }};
        const text='What is the '+[...attributes].reverse().join(' of the ')+' of Arbor?';
        const sop=attributes.map((attribute,i)=>
            '@h'+i+' semantic-goal.query concept="'+attribute+'" possessor='+(i?'$h'+(i-1):'"Arbor"'))
            .reverse().join('\n');
        const plan=groundRelationalProof(sop,{text});
        equal(plan.status,'grounded');
        const cursor=createRelationalCursor(plan);
        const session=createThinkingSession({definitions:worldCatalogTools,context:{worldCatalog}});
        let request;
        while ((request=cursor.next())) await cursor.observe(await session.submitText(request.requestText));
        const outcome=readRelationalTrace(cursor.outcome());
        equal(outcome.complete,true);
        deepEqual(outcome.values,['ochre']);
        deepEqual(dispatched.map(row=>row.attribute),attributes);
        deepEqual(dispatched.slice(1).map(row=>row.observedType),attributes.slice(1).map(()=>type));
    }
});

test('a property chain retains ordered modifiers and the complete named entity', () => {
    const text = 'What is the release date of the collection of Silver Valley?';
    const sop = [
        '@q semantic-goal.query concept="date" property="release" possessor=$c',
        '@c semantic-goal.query concept="collection" possessor=$n',
        '@n semantic-goal.query name="Silver" name="Valley"',
    ].join('\n');
    const result = groundRelationalProof(sop,{text});
    equal(result.status,'grounded');
    deepEqual(result.input,{entity:'Silver Valley',attributes:['collection','release date']});
    for (const altered of [
        sop.replace('name="Silver" name="Valley"', 'name="Valley" name="Silver"'),
        sop.replace('property="release"','property="release" property="planned"'),
        sop.replace('concept="collection"', 'concept="collection" quantity=several'),
        sop + '\n@other semantic-goal.query name="Unrelated"',
    ]) equal(groundRelationalProof(altered,{text}).status,'unmatched');
    const compound = sop.replace('name="Silver" name="Valley"', 'concept="valley" property="silver"');
    equal(groundRelationalProof(compound,{text}).status,'grounded');
});
