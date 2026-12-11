/** A complete observation batch has one consistent binding for call-scoped outputs. */
import { matchesDatatype, validateFact } from './contracts.mjs';
import { matchRecord, subst, walk, isVar } from './terms.mjs';
export function matchObserved(pattern, fact, tool, bindings) {
    const env = new Map(bindings);
    for (const output of tool.outputs)
        if (output.scope === 'row')
            env.delete(output.variable);
    if (!matchRecord(subst(pattern, env), fact, env))
        return null;
    for (const local of tool.locals ?? []) {
        const value = walk({ $var: local.variable }, env);
        if (!isVar(value) && !matchesDatatype(value, local.datatype, tool.types))
            return null;
    }
    for (const output of tool.outputs) {
        const value = walk({ $var: output.variable }, env);
        if (!isVar(value) && !matchesDatatype(value, output.datatype, tool.types))
            return null;
    }
    const joined = new Map(bindings);
    for (const output of tool.outputs)
        if (output.scope !== 'row') {
            const value = walk({ $var: output.variable }, env);
            if (!isVar(value))
                joined.set(output.variable, value);
        }
    return joined;
}
export function validateOutcomeFacts(facts, tool, outcome, catalog, bindings, { maxMatches = 50000, captureWitness = false } = {}) {
    facts.forEach(fact => validateFact(fact, catalog));
    const required = Array.from(outcome.observe.keys()).filter(ordinal => outcome.observe[ordinal].required);
    const witness = captureWitness ? { required: [], coverage: [] } : null;
    let matches = 0;
    const match = (pattern, fact, env) => { if (++matches > maxMatches)
        throw Error('Observation matching budget exhausted'); return matchObserved(pattern, fact, tool, env); };
    function cover(index, env) {
        if (index === facts.length)
            return env;
        for (const [observeOrdinal, spec] of outcome.observe.entries()) {
            const next = match(spec.pattern, facts[index], env);
            if (next) {
                const result = cover(index + 1, next);
                if (result) {
                    if (witness) witness.coverage[index] = { observeOrdinal, factOrdinal: index };
                    return result;
                }
            }
        }
        return null;
    }
    function requireAt(index, env) {
        if (index === required.length)
            return cover(0, env);
        const observeOrdinal = required[index];
        for (const [factOrdinal, fact] of facts.entries()) {
            const next = match(outcome.observe[observeOrdinal].pattern, fact, env);
            if (next) {
                const result = requireAt(index + 1, next);
                if (result) {
                    if (witness) witness.required[index] = { observeOrdinal, factOrdinal };
                    return result;
                }
            }
        }
        return null;
    }
    const result = requireAt(0, new Map(bindings));
    if (!result)
        throw Error('Observation facts do not consistently satisfy the declared footprint and required outputs');
    return { bindings: result, invalidate: outcome.invalidate.map(pattern => subst(pattern, bindings)), matches, ...(witness && { witness }) };
}
