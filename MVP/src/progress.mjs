/** Inspectable obligations and proof provenance, not an invented completion percentage. */
import { catalogSchemas } from './contracts.mjs';
import { serializeCircuit, parseSop, validateWires } from './sop.mjs';
import { createValueWriter, emitSemantic, decodeValueReference } from './values.mjs';
import { checkSemanticGoal } from './semantic-goal.mjs';
import { isVar, isRef, isData } from './terms.mjs';
const shape = fields => ({ open: false, fields: Object.fromEntries(Object.entries(fields).map(([name, type]) => [name, { type: type.replace(/\?$/, ''), required: !type.endsWith('?') }])) });
export const progressSchemas = {
    'agent.assessment': shape({ iteration: 'number', beliefRevision: 'number', root: 'string', concept: 'string', status: 'string', reason: 'string?', goal: 'ref?' }),
    'agent.obligation': shape({ assessment: 'ref', source: 'string', kind: 'string', concept: 'string', state: 'string', parent: 'ref?', relation: 'string?', pattern: 'ref?', value: 'term?', candidates: 'number?' }),
    'agent.proof': shape({ assessment: 'ref', kind: 'string', pattern: 'ref', parent: 'ref?', provider: 'string?', call: 'string?', selected: 'boolean?', cost: 'number?' }),
    'agent.guard': shape({ proof: 'ref', operator: 'string', left: 'term', right: 'term' }),
    'agent.policy-use': shape({ proof: 'ref', policy: 'string' }),
    'agent.support': shape({ node: 'ref', fact: 'ref' }),
    'agent.fact': shape({ name: 'string', active: 'boolean', mode: 'string', revision: 'number', pattern: 'ref', observedAt: 'number?', source: 'string?' }),
    'agent.evidence': shape({ fact: 'ref', revision: 'number', iteration: 'number', source: 'string', observedAt: 'number?' }),
    'agent.change': shape({ iteration: 'number', kind: 'string', fact: 'ref' }),
    'agent.inference': shape({ iteration: 'number', rule: 'string', conclusion: 'ref' }),
    'agent.completion': shape({ execution: 'string', status: 'string', detail: 'string' }),
    'agent.pattern': catalogSchemas['kb.pattern'],
};
const ref = id => ({ $ref: id });
export function makeProgressText({ executionId, request, assessments, changes, derivations, history, status, detail }) {
    const rows = [], values = createValueWriter('progress_value'), variables = new Map();
    let serial = 0;
    const fresh = prefix => prefix + '_' + (++serial);
    const term = value => {
        if (isVar(value)) {
            if (!variables.has(value.$var))
                variables.set(value.$var, 'v_' + (variables.size + 1));
            return { $var: variables.get(value.$var) };
        }
        if (isData(value) || value === null)
            return values.write(value);
        if (Array.isArray(value))
            return value.map(term);
        return value;
    };
    const pattern = value => { const id = fresh('pattern'); rows.push({ id: ref(id), type: 'agent.pattern', ...Object.fromEntries(Object.entries(value).map(([key, value]) => [key, term(value)])) }); return ref(id); };
    function supports(node, ids) { for (const fact of [...new Set(ids ?? [])])
        rows.push({ id: ref(fresh('support')), type: 'agent.support', node: ref(node), fact: ref('known_' + fact) }); }
    for (const record of history) {
        const id = 'known_' + record.id;
        rows.push({ id: ref(id), type: 'agent.fact', name: record.id, active: record.active, mode: record.mode, revision: record.revision, pattern: pattern(record.fact), ...(record.observedAt !== null && record.observedAt !== undefined ? { observedAt: record.observedAt } : {}), ...(record.source ? { source: record.source } : {}) });
        supports(id, record.support);
    }
    for (const assessment of assessments) {
        const id = fresh('assessment'), objective = assessment.objective, root = request?.root;
        rows.push({ id: ref(id), type: 'agent.assessment', iteration: assessment.iteration, beliefRevision: assessment.beliefRevision, root: root?.id.$ref ?? 'unknown', concept: root?.concept ?? 'unknown', status: assessment.status ?? (objective.ready ? 'solved' : 'pending'), ...(objective.reason ? { reason: objective.reason } : {}), ...(objective.goal ? { goal: pattern(objective.goal) } : {}) });
        const traces = objective.trace ?? [], identities = new Map(traces.map(trace => [trace.source, fresh('obligation')]));
        for (const trace of traces) {
            const node = identities.get(trace.source), parent = identities.get(trace.parent);
            rows.push({ id: ref(node), type: 'agent.obligation', assessment: ref(id), source: trace.source, kind: trace.kind, concept: trace.concept, state: trace.state, ...(parent ? { parent: ref(parent) } : {}), ...(trace.relation ? { relation: trace.relation } : {}), ...(trace.pattern ? { pattern: pattern(trace.pattern) } : {}), ...(Object.hasOwn(trace, 'value') ? { value: term(trace.value) } : {}), ...(trace.candidates !== undefined ? { candidates: trace.candidates } : {}) });
            supports(node, trace.support);
        }
        function proof(node, parent) {
            const identity = fresh('proof');
            rows.push({ id: ref(identity), type: 'agent.proof', assessment: ref(id), kind: node.kind, pattern: pattern(node.wanted), ...(parent ? { parent: ref(parent) } : {}), ...(node.provider ? { provider: node.provider } : {}), ...(node.call ? { call: 'p' + assessment.iteration + '_' + node.call, selected: node.call === assessment.selectedCall } : {}), ...(node.cost !== undefined ? { cost: node.cost } : {}) });
            if (node.fact)
                supports(identity, [node.fact]);
            for (const guard of node.guards ?? [])
                rows.push({ id: ref(fresh('guard')), type: 'agent.guard', proof: ref(identity), operator: guard.operator, left: term(guard.left), right: term(guard.right) });
            for (const policy of node.policies ?? [])
                rows.push({ id: ref(fresh('policy')), type: 'agent.policy-use', proof: ref(identity), policy });
            for (const child of node.children ?? [])
                proof(child, identity);
        }
        if (assessment.proof)
            proof(assessment.proof);
    }
    for (const change of changes) {
        for (const kind of ['added', 'removed', 'updated'])
            for (const fact of change[kind] ?? [])
                rows.push({ id: ref(fresh('change')), type: 'agent.change', iteration: change.iteration, kind: kind === 'added' ? 'confirmed' : kind === 'removed' ? 'invalidated' : 'reobserved', fact: ref('known_' + fact) });
        for (const evidence of change.evidence ?? [])
            rows.push({ id: ref(fresh('evidence')), type: 'agent.evidence', fact: ref('known_' + evidence.fact), revision: change.revision, iteration: change.iteration, source: evidence.source, ...(evidence.observedAt !== null ? { observedAt: evidence.observedAt } : {}) });
    }
    const seen = new Set();
    for (const derivation of derivations) {
        if (typeof derivation.conclusion !== 'string')
            continue;
        const key = [derivation.iteration, derivation.rule, derivation.conclusion, ...derivation.support].join('|');
        if (seen.has(key))
            continue;
        seen.add(key);
        const id = fresh('inference');
        rows.push({ id: ref(id), type: 'agent.inference', iteration: derivation.iteration, rule: derivation.rule, conclusion: ref('known_' + derivation.conclusion) });
        supports(id, derivation.support);
    }
    rows.push({ id: ref('completion'), type: 'agent.completion', execution: executionId, status, detail });
    return serializeCircuit(rows) + emitSemantic(values.wires);
}
export function validateProgress(text) {
    const wires = parseSop(text).wires, meta = wires.filter(w => !w.type.startsWith('semantic-goal.')), carriers = wires.filter(w => w.type.startsWith('semantic-goal.'));
    const errors = validateWires(meta, progressSchemas, { allowVariables: true }), ids = new Set(wires.map(w => w.id.$ref));
    for (const wire of wires)
        for (const [key, value] of Object.entries(wire))
            if (key !== 'id')
                for (const item of Array.isArray(value) ? value : [value])
                    if (isRef(item) && !ids.has(item.$ref))
                        errors.push('Unresolved progress reference ' + item.$ref);
    if (carriers.length) {
        const checked = checkSemanticGoal(emitSemantic(carriers), { mode: 'context' });
        if (!checked.ok)
            errors.push('Invalid semantic value carriers in progress');
        const map = new Map(carriers.map(w => [w.id.$ref, w])), used = new Set();
        for (const wire of meta)
            for (const value of Object.values(wire))
                if (isRef(value) && map.has(value.$ref))
                    try {
                        decodeValueReference(value, map, { used });
                    }
                    catch (error) {
                        errors.push(error.message);
                    }
        for (const carrier of carriers)
            if (!used.has(carrier.id.$ref))
                errors.push('Unreferenced progress value carrier ' + carrier.id.$ref);
    }
    return errors;
}
