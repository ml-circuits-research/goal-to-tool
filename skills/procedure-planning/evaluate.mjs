import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {createProcedureWorkspace, procedureTools} from './index.mjs';
import {groundSeatingProcedure} from './seating-profile.mjs';
import {readPinnedProcedureSources} from './node-source.mjs';
import frozen from './seating-heldout.mjs';

const host = resolve(process.argv[2] ?? '../nlu-demo');
const reader = process.argv[3] ?? 'rvss';
const {createNodePipeline} = await import(pathToFileURL(resolve(host,'scripts/node-pipeline.mjs')));
const sources = await readPinnedProcedureSources();
const worldName = 'w.seating';
const {text:schemaText, names:worldNames} = sources.worlds.get(worldName);

async function execute(goal) {
    const procedureWorkspace = createProcedureWorkspace({World:sources.library.World, worldName, schemaText,
        procedures:sources.compiled});
    const cursor = procedureWorkspace.start(goal);
    if (cursor.status !== 'ready') return cursor;
    const session = createThinkingSession({definitions:procedureTools, context:{procedureWorkspace}});
    try {
        let request;
        while ((request = cursor.next())) await cursor.observe(await session.submit({requestText:request.requestText}));
        return {...cursor.outcome(), records:procedureWorkspace.snapshot()};
    } finally { cursor.dispose(); }
}

function validSetup(outcome, count) {
    if (outcome?.status !== 'completed' || outcome.steps.length !== count + 1) return false;
    const [table,...seats] = outcome.records;
    return table.attrs.seats[0] === String(count) && seats.length === count &&
        seats.every((seat,index) => seat.attrs.table[0] === '$' + table.id && seat.attrs.n[0] === String(index + 1)) &&
        new Set(outcome.steps.map(step => step.calls[0]?.operation)).size === count + 1;
}

const resources = {readers:new Map()};
const records = [];
try {
    for (const row of frozen) {
        const hostSession = createNodePipeline({resources});
        let sop, syntax, baseline, baselineDecision, goalCount;
        try {
            await hostSession.handleTurn({text:row.text,id:1,reader,spell:false}, event => {
                if (event.stage === 1) syntax = event.detail;
                if (event.stage === 2) { sop = event.detail; goalCount = event.summary.split(', ').length; }
                if (event.stage === 3) baselineDecision = event.detail;
                if (event.answer) baseline = event.answer;
            });
        } finally { await hostSession.close(); }
        const goal = goalCount === 1 ? groundSeatingProcedure(sop, {text:row.text,worldNames}) : null;
        const observed = goal ? await execute(goal) : null;
        const oracle = row.seats ? await execute({act:'make',roles:{kind:'table setting',number:row.seats}}) : null;
        records.push({...row, sop, syntax, baseline, baselineDecision,
            admitted:Boolean(goal), outcome:observed?.status ?? 'unmatched',
            reason:observed?.reason, steps:observed?.steps,
            correct:validSetup(observed,row.seats),
            oracleCorrect:validSetup(oracle,row.seats)});
    }
} finally {
    await resources.factualStore?.close?.();
    for (const instance of resources.readers.values()) await instance.close?.();
}
console.log(JSON.stringify({reader, representable:sources.compiled.size, upstream:sources.definitions.length,
    positive:records.filter(row => row.seats).length, correct:records.filter(row => row.correct).length,
    oracleCorrect:records.filter(row => row.oracleCorrect).length,
    controlPartialWrites:records.filter(row => row.refusal && row.steps?.length).length,
    controlCompletions:records.filter(row => row.refusal && row.outcome === 'completed').length,
    records}, null, 2));
