import {stableKey} from '../../lib/terms.mjs';

const isDeepStrictEqual=(left,right)=>stableKey(left)===stableKey(right);

const box = value => value && Object.hasOwn(value,'$data') ? value.$data : value;
const catalog = 'knowledge.lookup-world-catalog';
const native = ['knowledge.relational.first','knowledge.relational.finish'];
export const relationalRead='knowledge.relational.read';
export const relationalFinish='knowledge.relational.finish';
const identity = call => typeof call?.operation === 'string' && call.operation &&
    call.handler === call.tool ? call.tool : undefined;
const hasCitations = rows => Array.isArray(rows) && rows.length &&
    rows.every(row=> typeof row?.url === 'string' && row.url.startsWith('https://'));

function receipt(trace,call) {
    const fact=trace.attempts?.find(row=>row.concept==='cognition-result'&&row.polarity==='positive'&&
        row.tool===call.tool&&row.status==='ok'&&row.complete===true&&isDeepStrictEqual(box(row.input),call.args.input));
    return fact && box(fact.value);
}

function witnessedTerminal(trace,call,value) {
    const observation=trace.observation;
    return trace.status==='solved' && observation?.status==='ok' && observation.complete===true &&
        observation.tool===call.tool && isDeepStrictEqual(observation.input,call.args.input) &&
        isDeepStrictEqual(observation.value,value);
}

function readNestedTrace(trace) {
    const {calls}=trace;
    const rendered=identity(calls.at(-1))===relationalFinish;
    const reads=rendered ? calls.slice(0,-1) : calls;
    const render=rendered ? calls.at(-1) : null;
    const attrs=reads[0]?.args?.input?.attributes;
    const steps=[];
    let previous;
    let bound=Array.isArray(attrs) && attrs.length>=2 && attrs.length<=4;
    for (const [i,call] of reads.entries()) {
        const value=receipt(trace,call);
        const citations=value?.path?.[i]?.citations;
        bound=bound && identity(call)===relationalRead && (!i || isDeepStrictEqual(call.args.input,previous)) &&
            call.args?.attribute===attrs[i] && i+1===value?.path?.length && hasCitations(citations);
        steps.push({calls:[call],input:call.args?.input,citations});
        previous=value;
    }
    const value=render && receipt(trace,render);
    const complete=Boolean(bound && reads.length===attrs.length && render && value &&
        new Set(calls.map(call=>call.operation)).size===calls.length &&
        isDeepStrictEqual(previous,render.args.input) && isDeepStrictEqual(value.values,previous.values) &&
        isDeepStrictEqual(value.citations,steps.flatMap(step=>step.citations)) && witnessedTerminal(trace,render,value));
    return {format:'native',calls,steps,complete,values:value?.values};
}

export function readRelationalTrace(trace) {
    if (Array.isArray(trace?.steps)) {
        const calls = trace.steps.flatMap(step=>step.calls ?? []);
        const complete = trace.status === 'proved' && trace.steps.length >= 2 && trace.steps.length <= 4 &&
            trace.steps.every(step=>step.calls?.length === 1 && identity(step.calls[0]) === catalog &&
                isDeepStrictEqual(step.calls[0].args.input,step.input) && hasCitations(step.citations));
        return {format:'cursor',calls,complete,steps:trace.steps,values:trace.values};
    }
    const calls = trace?.calls;
    if (!Array.isArray(calls)) return null;
    if (identity(calls[0])===relationalRead) return readNestedTrace(trace);
    if (!native.includes(identity(calls[0]))) return null;
    const link=receipt(trace,calls[0]);
    const terminal=calls[1] && receipt(trace,calls[1]);
    const matched = trace.status === 'solved' && calls.length === 2 &&
        calls.every((call,i)=>identity(call)===native[i]) && link?.entity && link.type &&
        isDeepStrictEqual(calls[0].args.input,calls[1].args.input) &&
        isDeepStrictEqual(calls[1].args.evidence_link,link) && terminal && witnessedTerminal(trace,calls[1],terminal);
    const first = Array.isArray(link?.citations) ? link.citations : [];
    const all = Array.isArray(terminal?.citations) ? terminal.citations : [];
    // Deployed native receipts concatenate the verified link and terminal citations in call order.
    const second = isDeepStrictEqual(all.slice(0,first.length),first) ? all.slice(first.length) : [];
    const steps = calls.map((call,i)=>({calls:[call],input:call.args?.input,citations:i===0?first:second}));
    return {format:'native',calls,steps,complete:Boolean(matched && hasCitations(first) && hasCitations(second) &&
        Array.isArray(terminal.values) && terminal.values.length),values:terminal?.values};
}
