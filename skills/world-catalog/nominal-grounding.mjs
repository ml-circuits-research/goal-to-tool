import {parseSop} from '../../lib/sop.mjs';
import {normalizeKey} from '../factual/keys.mjs';

const list = term => term === undefined ? [] : Array.isArray(term) ? term : [term];
const only = (wire, slots) => wire && Object.keys(wire).every(k => k === 'id' || k === 'type' || slots.includes(k));

function phrase(wire) {
    if (wire?.type !== 'syntax.nominal' || !only(wire, ['head', 'dependent']) || typeof wire.head !== 'string') return null;
    const words = [...list(wire.dependent), wire.head];
    if (!words.every(w => typeof w === 'string')) return null;
    return normalizeKey(words.join(' '))?.replace(/^the /u, '');
}

function sameInflection(surface, lemma) {
    if (typeof lemma !== 'string') return false;
    const base = normalizeKey(lemma);
    if (!base) return false;
    const word = normalizeKey(surface);
    if (word === base) return true;
    // Inflection is evidence for aligning the semantic predicate. Lookup still uses the full original wording.
    const forms = [base + 's', base + 'es', base + 'ed', base + 'ing'];
    if (base.endsWith('e')) forms.push(base + 'd', base.slice(0, -1) + 'ing');
    if (/[^aeiou]y$/u.test(base)) forms.push(base.slice(0, -1) + 'ies');
    return forms.includes(word);
}

export function alignPropertyReading(sop, syntax, witness) {
    if (!Array.isArray(syntax) || syntax.length !== 1 || typeof syntax[0] !== 'string' || syntax[0].length > 8192) return false;
    let syntactic, semantic;
    try {
        syntactic = parseSop(syntax[0]).wires;
        semantic = parseSop(sop).wires;
    } catch { return false; }
    // Consume the entire five-wire interrogative: what, copula, attribute, of, entity.
    if (syntactic.length !== 5 || semantic.length < 1 || semantic.length > 2) return false;
    const byId = new Map(syntactic.map(w => [w.id.$ref, w]));
    const clause = syntactic.find(w => w.type === 'syntax.clause');
    const of = syntactic.find(w => w.type === 'syntax.relation');
    if (!only(clause, ['form','verb','subject','complement']) || clause.form !== 'interrogative' ||
        !['is','are'].includes(clause.verb?.toLowerCase?.()) ||
        !only(of, ['marker','from','to']) || of.marker?.toLowerCase?.() !== 'of') return false;
    const subject = clause.subject?.$ref, complement = clause.complement?.$ref, entityId = of.to?.$ref;
    if (byId.size !== 5 || new Set([subject, complement, entityId]).size !== 3 || of.from?.$ref !== subject ||
        phrase(byId.get(complement)) !== 'what') return false;
    const attribute = normalizeKey(witness.attribute), entity = normalizeKey(witness.entity);
    if (!attribute || !entity || phrase(byId.get(subject)) !== attribute || phrase(byId.get(entityId)) !== entity) return false;

    const [root, named] = semantic;
    if (root.type !== 'semantic-goal.query' || !only(root, ['concept','possessor','whole','tense']) ||
        (root.tense !== undefined && root.tense !== 'present') || !sameInflection(attribute, root.concept)) return false;
    const owners = [...list(root.possessor), ...list(root.whole)];
    if (owners.length !== 1) return false;
    if (typeof owners[0] === 'string') return !named && normalizeKey(owners[0]) === entity;
    if (!named || owners[0]?.$ref !== named.id.$ref || named.type !== 'semantic-goal.query' ||
        !only(named, ['concept','property']) || typeof named.concept !== 'string') return false;
    const parts = [...list(named.property), named.concept];
    return parts.every(w => typeof w === 'string') && normalizeKey(parts.join(' ')) === entity;
}
