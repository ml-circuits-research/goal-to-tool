import {cognitiveRequest} from '../../tools/default/catalog.mjs';

const words = value => String(value).replaceAll('_', ' ');
const distinct = values => new Set(values).size > 1;

export function catalogClarification(candidates, input, evidence) {
    if (candidates.length < 2) return null;
    const fields = [...new Set(candidates.flatMap(c => Object.keys(c.identity)))].filter(key =>
        distinct(candidates.map(c => c.identity[key])));
    const differentTypes = distinct(candidates.map(c => c.type));
    const differentSlots = distinct(candidates.map(c => c.attribute));
    const choices = candidates.map(c => {
        const parts = [], terms = [];
        if (differentTypes) {
            const kind = words(c.type.split('.').at(-1));
            parts.push(kind);
            terms.push(kind, words(c.world.slice(2)));
        }
        for (const key of fields) {
            if (!Object.hasOwn(c.identity, key)) continue;
            const value = words(c.identity[key]);
            const name = key === 'n' ? 'number' : words(key);
            parts.push(name + ' ' + value);
            terms.push(value);
        }
        if (differentSlots) {
            parts.push(words(c.attribute));
            terms.push(words(c.attribute));
        }
        const label = parts.join(', ');
        const args = {...input, world: c.world, type: c.type, record: c.id, slot: c.attribute};
        return {label, terms, plan: {status: 'grounded', tool: 'knowledge.lookup-world-catalog',
            skill: 'world-catalog-attribute', requestText: cognitiveRequest('knowledge.lookup-world-catalog', args),
            evidence: {...evidence, selectedRecord: c.id, attribute: c.attribute}}};
    });
    if (choices.some(c => !c.label) || new Set(choices.map(c => c.label)).size !== choices.length) return null;
    return {status: 'needs_input', question: 'Which record for “' + input.entity +
        '” should I use for its ' + input.attribute + '?', choices, evidence};
}
