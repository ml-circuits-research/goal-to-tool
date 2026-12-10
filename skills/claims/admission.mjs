import {parseSop} from '../../lib/sop.mjs';

const interrogatives = /\b(?:who|whom|whose|what|where|when|which|why|how)\b/giu;
const relatives = new Set(['who', 'whom', 'whose', 'which', 'where', 'when']);
const spokenReport = /^(?:i|we|my|our)\b/iu;
const subjectOnset = /^(?:a|an|the|i|we|you|he|she|they|it|my|our|your|his|her|their|its)\b/iu;
const demonstrativeOnset = /^(?:this|these|that|those)\b/iu;
const sentenceMark = /[.!]$/u;
const contractedCopula = /^['’](?:s|m|re)$/iu;
const remember = /^remember\b/iu;
const explicitRetention = /^remember\s+that\b/iu;
const inversion = /^(?:am|is|are|was|were|has|have|had|do|does|did|will|would|shall|should|can|could|may|might|must)\b/iu;
const incompleteTail = /(?:\b(?:a|an|the|as|by|for|from|of|to|with|about|than)|\b(?:be|am|is|are|was|were)\s+(?:called|named|labelled|labeled|termed|defined|known))[.!]?$/iu;
const unfinished = /(?:_{2,}|\.{2,}|…)[.!]?$/u;
const copula = /^(?:be|am|is|are|was|were|been|being)$/iu;
const naming = /^(?:call(?:s|ed|ing)?|nam(?:e|es|ed|ing)|label(?:s|led|ed|ling|ing)?|term(?:s|ed|ing)?|defin(?:e|es|ed|ing))$/iu;
const supportVerb = /^(?:have|has|had|having)$/iu;
const list = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
const word = value => typeof value === 'string' ? value.toLowerCase() : '';
const ref = value => value?.$ref;

function syntaxAdmission(source, explicit) {
    if (typeof source !== 'string' || source.length > 16384) return null;
    const {wires} = parseSop(source);
    if (!wires.length || wires.length > 80) return null;
    const index = new Map(wires.map(wire => [ref(wire.id), wire]));
    const clauses = wires.filter(wire => wire.type === 'syntax.clause');
    if (clauses.some(clause => clause.form === 'interrogative')) return {interrogative: true, relatives: []};
    const links = new Map();
    const embedded = new Set();
    const relativeLinks = [];
    const linked = (from, to) => {
        if (!from || !to) return;
        if (!links.has(from)) links.set(from, []);
        links.get(from).push(to);
    };
    const subordinate = (from, to) => {
        if (index.get(to)?.type === 'syntax.clause') embedded.add(to);
        linked(from, to);
    };
    for (const wire of wires) {
        const id = ref(wire.id);
        if (wire.type === 'syntax.relation') {
            const from = ref(wire.from), to = ref(wire.to);
            if (!index.has(from) || !index.has(to)) return null;
            subordinate(from, to);
            if (index.get(from).type === 'syntax.nominal' && index.get(to).type === 'syntax.clause') {
                const marker = word(wire.marker);
                const who = index.get(ref(index.get(to).subject));
                const token = marker || word(who?.head);
                if (relatives.has(token)) relativeLinks.push({from, token});
            }
        }
        if (wire.type === 'syntax.clause') {
            for (const role of ['subject', 'complement', 'modifier']) {
                for (const term of list(wire[role])) {
                    if (role === 'subject') linked(id, ref(term));
                    else subordinate(id, ref(term));
                }
            }
        }
        if (wire.type === 'syntax.coordination') {
            const [first, ...rest] = list(wire.conjunct).map(ref);
            if (wire.conjunction === 'and') for (const later of rest) subordinate(first, later);
            for (const term of [first, ...rest]) linked(id, term);
        }
    }
    const roots = clauses.filter(clause => !embedded.has(ref(clause.id)));
    if (roots.length !== 1) return null;
    const [main] = roots;
    if (explicit ? main.form !== 'imperative' || !remember.test(word(main.verb)) :
        main.form !== 'declarative' || !main.subject || typeof main.verb !== 'string') return null;
    if (clauses.some(clause => clause !== main && !['declarative', 'nonfinite'].includes(clause.form))) return null;
    const reachable = new Set();
    function visit(id) {
        if (reachable.has(id)) return;
        reachable.add(id);
        for (const target of links.get(id) ?? []) visit(target);
    }
    visit(ref(main.id));
    if (clauses.some(clause => !reachable.has(ref(clause.id)))) return null;
    if (explicit && !clauses.some(clause => clause !== main && clause.form === 'declarative' && clause.subject && clause.verb))
        return null;

    function missingComplement(clause) {
        const verb = word(clause.verb);
        if (clause.complement || (!naming.test(verb) && !supportVerb.test(verb) && !copula.test(verb))) return false;
        // Copulas also accept a predicative modifier or a linked locative phrase.
        return !copula.test(verb) || !list(clause.modifier).some(term => typeof term === 'string' || ref(term)) &&
            !(links.get(ref(clause.id)) ?? []).some(id => id !== ref(clause.subject));
    }
    return {
        missing: clauses.some(missingComplement),
        relatives: relativeLinks.filter(({from}) => reachable.has(from)).map(({token}) => token),
        contracted: contractedCopula.test(word(main.verb)),
        subjectHead: word(index.get(ref(main.subject))?.head),
        interrogative: clauses.some(clause => list(clause.modifier)
            .some(term => /^(?:how|why|what|where|when)$/iu.test(word(term)))),
    };
}

/** Return an admission decision without mutating claim memory. */
export function statementAdmission(read, text, syntax) {
    if (!read || typeof text !== 'string' || !text.trim() || text.length > 4000) return 'unsupported-assertion';
    const surface = text.trim().replace(/"(?:[^"\\]|\\.)*"|“[^”]*”/gu, ' quoted ').trim();
    const tokens = [...surface.matchAll(interrogatives)].map(([token]) => word(token));
    if (/\?/u.test(surface) || inversion.test(surface) ||
        /^(?:who|whom|whose|what|where|when|which|why|how)\b/iu.test(surface))
        return 'interrogative-assertion';
    const explicit = read.kind === 'task' && read.tree.concept === 'remember' && remember.test(surface);
    if (incompleteTail.test(surface) || unfinished.test(surface)) return 'incomplete-assertion';
    // Public tool contracts can carry one syntax witness. Existing callers that
    // pass only a semantic assertion can still supply explicit statement text.
    if (syntax === undefined || (Array.isArray(syntax) && syntax.length === 0)) {
        if (tokens.length) return 'interrogative-assertion';
        const supported = remember.test(surface)
            ? explicit && explicitRetention.test(surface)
            : spokenReport.test(surface) || sentenceMark.test(surface);
        return supported ? 'accepted' : 'claim-confirmation-required';
    }
    if (!Array.isArray(syntax) || syntax.length !== 1) return 'claim-confirmation-required';
    let form;
    try { form = syntaxAdmission(syntax[0], explicit); } catch { return 'claim-confirmation-required'; }
    const relativeTokens = form?.relatives.slice() ?? [];
    for (const token of tokens) {
        const match = relativeTokens.indexOf(token);
        if (match === -1) return 'interrogative-assertion';
        relativeTokens.splice(match, 1);
    }
    if (!form) return 'claim-confirmation-required';
    if (form.interrogative) return 'interrogative-assertion';
    if (form.missing) return 'incomplete-assertion';
    if (!explicit && !sentenceMark.test(surface)) {
        // Without an end mark, require an affirmative subject cue. A bare
        // sequence of lower-case names or nouns can also be a search fragment.
        if (demonstrativeOnset.test(surface) || !subjectOnset.test(surface) && !/^\p{Lu}/u.test(surface))
            return 'claim-confirmation-required';
        // A contraction in a title or modifier cannot supply the main copula.
        if (form.contracted && !surface.toLowerCase().replace(/[’]/gu, "'").split(/\s+/u)
            .some(token => [form.subjectHead + "'s", form.subjectHead + "'m", form.subjectHead + "'re"].includes(token)))
            return 'claim-confirmation-required';
    }
    return 'accepted';
}
