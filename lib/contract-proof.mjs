/** Describe occurrences in declarations before the planner freshens or binds them. */
import { isVar } from './terms.mjs';

export function describeContractProof(tool, provideOrdinal, facts) {
    const variables = new Map();
    function variable(name) {
        if (!variables.has(name))
            variables.set(name, variables.size);
        return variables.get(name);
    }
    const ports = [['input', tool.params], ['output', tool.outputs], ['local', tool.locals ?? []]]
        .flatMap(([direction, declarations]) => declarations.map((port, ordinal) => ({
            direction, ordinal, datatype: port.datatype, variable: variable(port.variable)
        })));
    function pattern({ concept, polarity, ...slots }, ordinal) {
        return { ordinal, concept, polarity, slots: Object.keys(slots).sort().map(role => ({
            role, datatype: facts.get(concept).slots[role].datatype,
            ...(isVar(slots[role]) ? { variable: variable(slots[role].$var) } : { term: structuredClone(slots[role]) })
        })) };
    }
    return { provide: pattern(tool.provides[provideOrdinal], provideOrdinal),
        needs: tool.needs.map(pattern), ports };
}
