// Historical sidecar for comparison with the host-owned cursor.
import {field, result} from '../../tools/default/reasoning-common.mjs';
import {maxHops, validPart} from './index.mjs';

const tool = 'knowledge.prove-relation';
const unique = values => [...new Set(values)];

function invalid() {
    return result({}, 'A bounded catalog and two to four explicit property names are required.', {status: 'invalid'});
}

export async function proveRelation({entity, attributes} = {}, {worldCatalog, signal} = {}) {
    if (!validPart(entity) || !Array.isArray(attributes) || attributes.length < 2 ||
        attributes.length > maxHops || !attributes.every(validPart) || typeof worldCatalog?.lookup !== 'function') return invalid();

    const steps = [], citations = [], seen = new Set();
    let binding = {entity};
    const stopped = (reason, failed) => result({reason, steps, failed, citations},
        'The source chain stopped at property ' + failed.attribute + ' for ' + failed.entity + ' (' + reason + ').',
        {status: reason === 'budget' ? 'partial' : 'not-found', evidence: citations, epistemic: 'summary'});
    for (let hop = 0; hop < attributes.length; hop++) {
        signal?.throwIfAborted();
        const input = {...binding, attribute: attributes[hop]};
        const observation = await worldCatalog.lookup(input, {signal, maxBytes: 48_000, limit: 16});
        signal?.throwIfAborted();
        if (observation.status !== 'ok' || !observation.complete) return stopped(observation.status, input);
        const values = unique(observation.values.map(row => row.value));
        if (!values.length || !observation.entity?.id || !observation.schemaSlot ||
            !observation.values.every(row => row.id && /^https:\/\//u.test(row.url))) return stopped('uncited', input);
        const key = JSON.stringify([observation.entity.id, observation.attribute]);
        if (seen.has(key)) return stopped('cyclic', input);
        seen.add(key);
        const support = [...observation.entity.lexicalEvidence ?? [], ...observation.values];
        citations.push(...support);
        steps.push({tool: 'knowledge.lookup-world-catalog', input, entity: observation.entity.name,
            slot: observation.schemaSlot, values, citations: support, bytes: observation.bytes});
        if (hop === attributes.length - 1) return result({values, steps, citations},
            'The sources report ' + values.join(', ') + ' through ' + steps.map(step => step.slot).join(' → ') + '.',
            {epistemic: 'entailed', evidence: citations});

        const targets = unique(observation.targetTypes ?? []);
        if (values.length !== 1) return stopped('multiple-intermediate-values', input);
        if (!validPart(values[0]) || !targets.length) return stopped('untyped-intermediate-value', input);
        // A declared target supplies a type constraint, not a string similarity hint.
        // If the schema permits more than one target type, resolve the identity before
        // choosing the next lookup. A missing property cannot disambiguate a name.
        if (targets.length > 1) {
            if (typeof worldCatalog.find !== 'function') return stopped('unresolved-target-type', input);
            const found = await worldCatalog.find(values[0], {signal, maxBytes: 48_000, limit: 64});
            if (!found.complete) return stopped(found.status, input);
            const candidates = found.candidates.filter(row => targets.includes(row.type));
            if (candidates.length !== 1) return stopped('unresolved-target-type', input);
            steps.at(-1).resolution = {entity: values[0], declaredTypes: targets,
                type: candidates[0].type, bytes: found.bytes};
            binding = {entity: values[0], type: candidates[0].type};
        } else binding = {entity: values[0], type: targets[0]};
    }
}

export const relationalProofTools = Object.freeze([{
    name: tool, family: 'knowledge', kind: 'read',
    description: 'Resolve a bounded chain of source-attributed typed catalog properties.',
    semantics: 'Each lookup uses a uniquely observed textual value and its declared target schema. Stops on missing, ambiguous, unsupported or conflicting observations.',
    inputFields: [field('entity', 'string'), field('attributes', 'Strings')],
    run: proveRelation,
}]);
