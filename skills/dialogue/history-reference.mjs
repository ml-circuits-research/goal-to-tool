import {parseSop} from '../../lib/sop.mjs';

const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const only = (node, fields) => Object.keys(node ?? {}).every(key => ['id', 'type', ...fields].includes(key));
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const actions = new Set(['summarize', 'recap']);
const delivery = new Set(['give', 'provide', 'show']);
const nouns = new Set(['summary', 'recap', 'overview']);
const pronouns = new Set(['them', 'these', 'those']);
const lengths = new Set(['brief', 'short', 'concise']);
const syntaxModifiers = new Set(['a', 'the', ...lengths]);
const goalTypes = new Set(['semantic-goal.query', 'semantic-goal.task']);

function syntaxReference(source) {
    const documents = list(source);
    if (documents.length !== 1 || typeof documents[0] !== 'string' || documents[0].length > 8192)
        return null;
    const {wires} = parseSop(documents[0]);
    const root = wires[0];
    if (root?.type !== 'syntax.clause' || root.form !== 'imperative' ||
        !only(root, ['form', 'verb', 'complement', 'modifier']) ||
        !list(root.modifier).every(modifier => lower(modifier) === 'please'))
        return null;

    const byId = new Map(wires.map(wire => [wire.id.$ref, wire]));
    const get = ref => byId.get(ref?.$ref);
    const reference = node => node?.type === 'syntax.nominal' && only(node, ['head']) && pronouns.has(lower(node.head));
    const verb = lower(root.verb);
    const complements = list(root.complement).map(get);
    if (actions.has(verb) && wires.length === 2 && complements.length === 1 && reference(complements[0]))
        return {verb, pronoun: lower(complements[0].head)};

    const relation = wires.find(wire => wire.type === 'syntax.relation');
    const summary = complements.find(node => node?.type === 'syntax.nominal' && nouns.has(lower(node.head)));
    if (!delivery.has(verb) || !summary || !only(summary, ['head', 'dependent']) ||
        wires.length !== complements.length + 3 || complements.length > 2 ||
        !complements.every(node => node === summary ||
            node?.type === 'syntax.nominal' && lower(node.head) === 'me' && only(node, ['head'])) ||
        !list(summary.dependent).every(term => syntaxModifiers.has(lower(term))) ||
        lower(relation?.marker) !== 'of' || relation.from?.$ref !== summary.id.$ref ||
        !only(relation, ['marker', 'from', 'to']) || !reference(get(relation.to)))
        return null;
    return {verb, pronoun: lower(get(relation.to).head), noun: lower(summary.head)};
}

/** Require both the source reference and a compatible, unqualified semantic goal. */
export function isHistorySelectionRequest(goal, syntax) {
    if (typeof goal !== 'string' || goal.length > 4096) return false;
    try {
        const witness = syntaxReference(syntax);
        if (!witness) return false;
        const {wires} = parseSop(goal);
        const root = wires[0];
        if (!goalTypes.has(root?.type) || root.concept !== witness.verb || root.agent !== 'assistant' ||
            !only(root, ['concept', 'agent', 'theme', 'recipient', 'manner']) ||
            (root.recipient !== undefined && root.recipient !== 'user') ||
            (root.manner !== undefined && root.manner !== 'please'))
            return false;
        const find = ref => wires.find(wire => wire.id.$ref === ref?.$ref);
        const reference = value => {
            const node = find(value);
            if (node?.type !== 'semantic-goal.query' || !only(node, ['concept', 'possessor', 'inferred']))
                return false;
            return (node.concept === witness.pronoun && node.possessor === undefined) ||
                (node.concept === 'reply' && node.possessor === 'assistant' &&
                    list(node.inferred).includes('concept'));
        };

        if (!witness.noun)
            return root.theme === witness.pronoun ? wires.length === 1 : wires.length === 2 && reference(root.theme);

        const summary = find(root.theme);
        if (!goalTypes.has(summary?.type) || summary.concept !== witness.noun ||
            !only(summary, ['concept', 'possessor', 'property']) ||
            !list(summary.property).every(term => lengths.has(term)))
            return false;
        return summary.possessor === witness.pronoun
            ? wires.length === 2 : wires.length === 3 && reference(summary.possessor);
    } catch {
        return false;
    }
}
