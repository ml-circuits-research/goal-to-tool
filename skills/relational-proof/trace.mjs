import {isDeepStrictEqual} from 'node:util';

const box = value => value && Object.hasOwn(value,'$data') ? value.$data : value;
const catalog = 'knowledge.lookup-world-catalog';
const native = ['knowledge.relational.first','knowledge.relational.finish'];
const identity = call => typeof call?.operation === 'string' && call.operation &&
    call.handler === call.tool ? call.tool : undefined;
const hasCitations = rows => Array.isArray(rows) && rows.length &&
    rows.every(row=> typeof row?.url === 'string' && row.url.startsWith('https://'));

export function readRelationalTrace(trace) {
    if (Array.isArray(trace?.steps)) {
        const calls = trace.steps.flatMap(step=>step.calls ?? []);
        const complete = trace.status === 'proved' && trace.steps.length >= 2 && trace.steps.length <= 4 &&
            trace.steps.every(step=>step.calls?.length === 1 && identity(step.calls[0]) === catalog &&
                isDeepStrictEqual(step.calls[0].args.input,step.input) && hasCitations(step.citations));
        return {format:'cursor',calls,complete,steps:trace.steps,values:trace.values};
    }
    const calls = trace?.calls;
    if (!Array.isArray(calls) || !native.includes(identity(calls[0]))) return null;
    const receipt = call => {
        const fact = trace.attempts?.find(row=>row.concept === 'cognition-result' &&
            row.polarity === 'positive' && row.tool === call.tool && row.status === 'ok' && row.complete === true &&
            isDeepStrictEqual(box(row.input),call.args.input));
        return fact && box(fact.value);
    };
    const link = receipt(calls[0]);
    const terminal = calls[1] && receipt(calls[1]);
    const observation = trace.observation;
    const matched = trace.status === 'solved' && calls.length === 2 &&
        calls.every((call,i)=>identity(call)===native[i]) && link?.entity && link.type &&
        isDeepStrictEqual(calls[0].args.input,calls[1].args.input) &&
        isDeepStrictEqual(calls[1].args.evidence_link,link) && terminal &&
        observation?.status === 'ok' && observation.complete === true && observation.tool === calls[1].tool &&
        isDeepStrictEqual(observation.input,calls[1].args.input) && isDeepStrictEqual(observation.value,terminal);
    const first = Array.isArray(link?.citations) ? link.citations : [];
    const all = Array.isArray(terminal?.citations) ? terminal.citations : [];
    // Deployed native receipts concatenate the verified link and terminal citations in call order.
    const second = isDeepStrictEqual(all.slice(0,first.length),first) ? all.slice(first.length) : [];
    const steps = calls.map((call,i)=>({calls:[call],input:call.args?.input,citations:i===0?first:second}));
    return {format:'native',calls,steps,complete:Boolean(matched && hasCitations(first) && hasCitations(second) &&
        Array.isArray(terminal.values) && terminal.values.length),values:terminal?.values};
}
