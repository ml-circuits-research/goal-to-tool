/**
 * Lossless semantic-goal boundary, pinned to soplang-nlu's form checker.
 * Schema/checker provenance and MIT notice: docs/legal/soplang-nlu-LICENSE.txt.
 * No original-language analysis, retrieval, planning or execution takes place here.
 */
export const SEMANTIC_GOAL_UPSTREAM = Object.freeze({
    repository: 'https://github.com/ml-circuits-research/soplang-nlu',
    commit: 'ba24630b086b0c01219e64bffd33fdb5cda028ac',
    schemaPath: 'schemas/semantic-goal/schema.sop',
    schemaSha256: '10b5be713319befcaac32b3bd86a1fab37f1d74ecbd5a6d5e20dc46189d17670',
    checkerPath: 'lib/semantic-goal.mjs',
});
// Generated from the pinned schema: inlining metadata keeps this module usable
// in Node and in a browser without filesystem access or a module loader plugin.
const typeNames = 'info query task constraint expressive attachment profile preference desire intention opinion suggestion commitment declaration answer correction agreement disagreement acknowledgement topic'.split(' ');
const schemaRows = String.raw `
concept kind=string head=true
name kind=string many=true
property kind=string kind=ref type=semantic-goal.wire many=true
most kind=string many=true
more kind=string many=true
less kind=string many=true
least kind=string many=true
quantity kind=integer kind=atom
year kind=integer
month kind=integer
day kind=integer
measure kind=integer kind=decimal
minimum kind=integer kind=decimal
maximum kind=integer kind=decimal
animacy enum=human enum=nonhuman
gender enum=female enum=male
unit kind=string kind=ref type=semantic-goal.wire
rate kind=string kind=integer kind=ref type=semantic-goal.wire many=true
either kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
relation enum=before enum=after enum=until enum=since enum=during enum=within enum=between enum=around enum=near enum=inside enum=outside enum=above enum=below enum=behind enum=across enum=along enum=against enum=beyond enum=toward enum=through
text kind=string
tense enum=past enum=present enum=future
aspect enum=progressive enum=perfect many=true
modality enum=possibility enum=necessity
polarity enum=negative enum=asked
identity enum=asked
focus enum=addition enum=only enum=even enum=particular
certainty enum=uncertain enum=sure
emphasis enum=strong
attitude enum=positive enum=negative enum=hope
degree enum=high enum=low enum=excess enum=enough
speaker kind=atom kind=ref type=semantic-goal.wire
mood enum=hypothetical
agent kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true argument=subject argument=holder
theme kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true argument=object argument=holder
recipient kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
possessor kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
whole kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
location kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
time kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
source kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
destination kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
beneficiary kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
instrument kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
manner kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
cause kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
concession kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
result kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
purpose kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
condition kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
topic kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true argument=object
duration kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
frequency kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
accompanier kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
standard kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
exception kind=string kind=integer kind=atom kind=ref type=semantic-goal.wire many=true
given kind=ref type=semantic-goal.info type=semantic-goal.constraint type=semantic-goal.attachment type=semantic-goal.profile type=semantic-goal.preference type=semantic-goal.desire type=semantic-goal.intention type=semantic-goal.opinion type=semantic-goal.commitment type=semantic-goal.declaration type=semantic-goal.answer type=semantic-goal.correction type=semantic-goal.agreement type=semantic-goal.disagreement many=true
depends kind=ref type=semantic-goal.query type=semantic-goal.task many=true
inferred kind=atom many=true
`;
export const semanticGoalSchema = (() => {
    const slots = Object.create(null), order = [];
    for (const row of schemaRows.trim().split('\n')) {
        const key = row.split(' ', 1)[0];
        const all = name => [...row.matchAll(new RegExp(`\\s${name}=(\\S+)`, 'gu'))].map(match => match[1]);
        order.push(key);
        slots[key] = Object.freeze({
            kinds: Object.freeze(all('kind')),
            options: Object.freeze(all('enum')),
            targets: Object.freeze(all('type')),
            many: all('many')[0] === 'true',
        });
    }
    return Object.freeze({
        types: Object.freeze(typeNames.map(name => 'semantic-goal.' + name)),
        slots: Object.freeze(slots),
        order: Object.freeze(order),
    });
})();
const ROLE_ATOMS = new Set(['user', 'assistant', 'asked']);
const QUANTITY_ATOMS = new Set(['all', 'some', 'none', 'several', 'more', 'less', 'asked']);
const SPEAKER_ATOMS = new Set(['assistant', 'system', 'user']);
const LINK_KEYS = new Set(['given', 'depends']);
// Union of the pinned goal-word tables used by isLinkingWord in checkForm.
const LINKING_KEYS = new Set('about above across after against along although among around as at because before behind below beneath beside between beyond by despite down during except for from if in inside into like near of off on onto out outside over past per since so than though through throughout till to toward towards under unless until up upon via when whether while with within without'.split(' '));
const atomsOf = key => key === 'quantity' ? QUANTITY_ATOMS : key === 'speaker' ? SPEAKER_ATOMS : ROLE_ATOMS;
const valueKind = raw => raw.startsWith('"') ? 'string' : raw.startsWith('$') ? 'ref' : /^-?\d+$/u.test(raw) ? 'integer' : /^-?\d*\.\d+$/u.test(raw) ? 'decimal' : 'atom';
function decoded(raw, kind) {
    if (kind === 'ref')
        return { $ref: raw.slice(1) };
    if (kind === 'decimal')
        return Number(raw);
    if (kind === 'integer') {
        const number = Number(raw);
        return Number.isSafeInteger(number) ? number : BigInt(raw);
    }
    if (kind === 'string') {
        try {
            return JSON.parse(raw);
        }
        catch {
            return undefined;
        }
    }
    return raw;
}
function readWires(sourceText) {
    if (typeof sourceText !== 'string')
        throw new TypeError('Semantic-goal source must be text');
    let nonemptyLine = 0;
    return sourceText.split('\n').flatMap((line, offset) => {
        if (!line.trim())
            return [];
        const number = ++nonemptyLine;
        const head = /^@([A-Za-z0-9_.-]+)\s+([a-z][a-z.-]*)(?=\s|$)/u.exec(line);
        if (!head)
            throw new SyntaxError(`Line ${number} is not a wire: ${line.slice(0, 40)}`);
        const rest = line.slice(head[0].length);
        const matches = [...rest.matchAll(/\s+([a-z_]+)=("(?:[^"\\]|\\.)*"|[^\s"]+)/gu)];
        if (matches.reduce((sum, match) => sum + match[0].length, 0) !== rest.trimEnd().length) {
            throw new SyntaxError(`Line ${number} has text that is no key=value pair`);
        }
        const attrs = Object.create(null);
        const slots = matches.map(match => {
            const key = match[1], raw = match[2], kind = valueKind(raw), value = decoded(raw, kind);
            if (!Object.hasOwn(attrs, key))
                attrs[key] = value;
            else if (Array.isArray(attrs[key]))
                attrs[key].push(value);
            else
                attrs[key] = [attrs[key], value];
            return { key, raw, kind, value };
        });
        return [{ id: head[1], type: head[2], attrs, slots, sourceLine: line, line: offset + 1 }];
    });
}
function references(wire, includeLinks = true) {
    return wire.slots.filter(slot => slot.kind === 'ref' && (includeLinks || !LINK_KEYS.has(slot.key)))
        .map(slot => slot.raw.slice(1));
}
function reachedFrom(wires, root, includeLinks = true) {
    const byId = new Map(wires.map(wire => [wire.id, wire])), reached = new Set(), queue = [root];
    for (let at = 0; at < queue.length; at++) {
        const id = queue[at];
        if (reached.has(id) || !byId.has(id))
            continue;
        reached.add(id);
        queue.push(...references(byId.get(id), includeLinks));
    }
    return reached;
}
/**
 * Check exactly the pinned checkForm structural rules in circuit mode.
 * Context mode is an explicit compiler API extension: the same typed wires form
 * a bag, so there is no goal, connectivity requirement, or links-on-a-copy rule.
 * It does not reinterpret any wire kind as executable.
 *
 * Values retain their lexical kind in slots. attrs is only a convenient view:
 * one occurrence is scalar, repeated occurrences are arrays, and unsafe integers
 * are bigint. sourceText is the caller's exact original text.
 */
export function checkSemanticGoal(sourceText, { mode = 'circuit' } = {}) {
    if (mode !== 'circuit' && mode !== 'context')
        throw new TypeError('Semantic-goal mode must be circuit or context');
    let wires;
    try {
        wires = readWires(sourceText);
    }
    catch (error) {
        return { ok: false, root: null, sourceText, wires: [], findings: [{ code: 'not-a-circuit', message: error.message }] };
    }
    const root = mode === 'circuit' ? wires[0]?.id ?? null : null;
    if (!wires.length) {
        return { ok: mode === 'context', root, sourceText, wires, findings: mode === 'context' ? [] : [{ code: 'empty-circuit' }] };
    }
    const findings = [], byId = new Map(), goal = wires[0];
    for (const wire of wires) {
        if (byId.has(wire.id))
            findings.push({ code: 'duplicate-id', wire: wire.id });
        byId.set(wire.id, wire);
    }
    for (const wire of wires) {
        if (!semanticGoalSchema.types.includes(wire.type)) {
            findings.push({ code: 'unknown-type', wire: wire.id, value: wire.type });
            continue;
        }
        const seen = new Map();
        let last = -1;
        for (const { key, raw, kind } of wire.slots) {
            const slot = semanticGoalSchema.slots[key];
            if (!slot) {
                findings.push({ code: LINKING_KEYS.has(key) ? 'linking-word-key' : 'unknown-key', wire: wire.id, key });
                continue;
            }
            seen.set(key, (seen.get(key) ?? 0) + 1);
            if (seen.get(key) > 1 && !slot.many)
                findings.push({ code: 'repeated-key', wire: wire.id, key });
            const position = semanticGoalSchema.order.indexOf(key);
            if (position < last)
                findings.push({ code: 'key-order', wire: wire.id, key });
            last = Math.max(last, position);
            if (slot.options.length) {
                if (!slot.options.includes(raw))
                    findings.push({ code: 'unknown-value', wire: wire.id, key, value: raw });
                continue;
            }
            if (!slot.kinds.includes(kind)) {
                findings.push({ code: 'wrong-value-kind', wire: wire.id, key, value: raw });
                continue;
            }
            if (kind === 'atom' && key !== 'inferred' && !atomsOf(key).has(raw))
                findings.push({ code: 'unknown-value', wire: wire.id, key, value: raw });
            if (kind === 'string') {
                let text;
                try {
                    text = JSON.parse(raw);
                }
                catch {
                    findings.push({ code: 'bad-quote', wire: wire.id, key });
                    continue;
                }
                if (key !== 'text' && /\s/u.test(text.trim()))
                    findings.push({ code: 'several-words', wire: wire.id, key, value: text });
                if (!text.trim())
                    findings.push({ code: 'empty-value', wire: wire.id, key });
            }
            if (kind === 'ref') {
                const target = byId.get(raw.slice(1));
                if (!target)
                    findings.push({ code: 'missing-wire', wire: wire.id, key, value: raw });
                else if (target === wire)
                    findings.push({ code: 'refers-to-itself', wire: wire.id, key });
                else if (!slot.targets.includes('semantic-goal.wire') && !slot.targets.includes(target.type)) {
                    findings.push({ code: 'wrong-wire-type', wire: wire.id, key, value: raw });
                }
            }
        }
        for (const { key, raw } of wire.slots)
            if (key === 'inferred' && (!seen.has(raw) || raw === 'inferred' || LINK_KEYS.has(raw)))
                findings.push({ code: 'inferred-key-absent', wire: wire.id, key, value: raw });
        if (wire.type === 'semantic-goal.attachment' && !seen.has('text'))
            findings.push({ code: 'attachment-without-text', wire: wire.id });
        if (wire.type !== 'semantic-goal.attachment' && seen.has('text'))
            findings.push({ code: 'text-outside-attachment', wire: wire.id });
        if (!wire.slots.length)
            findings.push({ code: 'empty-wire', wire: wire.id });
        if (mode === 'circuit' && wire !== goal && wire.slots.some(slot => LINK_KEYS.has(slot.key))) {
            findings.push({ code: 'links-on-a-copy', wire: wire.id });
        }
    }
    if (mode === 'circuit') {
        const own = reachedFrom(wires, goal.id, false);
        // Pinned checkForm permits relative gaps under the goal's property.
        const clause = new Set();
        for (const slot of goal.slots) {
            if (slot.key !== 'property' || slot.kind !== 'ref')
                continue;
            for (const id of reachedFrom(wires, slot.raw.slice(1), false))
                if (id !== goal.id)
                    clause.add(id);
        }
        if (wires.some(wire => own.has(wire.id) && !clause.has(wire.id) && references(wire).includes(goal.id)))
            findings.push({ code: 'goal-referred', wire: goal.id });
        const reached = reachedFrom(wires, goal.id);
        for (const wire of wires)
            if (!reached.has(wire.id))
                findings.push({ code: 'loose-wire', wire: wire.id });
    }
    return { ok: findings.length === 0, root, sourceText, wires, findings };
}
/** The strict throwing entry point; diagnostic findings remain machine-readable. */
export function parseSemanticGoal(sourceText, options) {
    const checked = checkSemanticGoal(sourceText, options);
    if (!checked.ok) {
        const detail = checked.findings.map(finding => [finding.code, finding.wire && '@' + finding.wire, finding.key, finding.message].filter(Boolean).join(' ')).join('; ');
        const error = new SyntaxError('Invalid semantic-goal: ' + detail);
        error.findings = checked.findings;
        error.result = checked;
        throw error;
    }
    return checked;
}

/** Read an explicitly requested role from a checked graph without replacing its noun reference. */
export function queriedTarget(slot, byId) {
    if (!slot || ['identity', 'polarity', 'quantity'].includes(slot.key))
        return null;
    if (slot.kind === 'atom' && slot.value === 'asked')
        return { kind: 'bare', role: slot.key, slot };
    if (slot.kind !== 'ref')
        return null;
    const target = byId.get(slot.value.$ref);
    if (target?.type !== 'semantic-goal.query')
        return null;
    const identity = target.slots.find(entry => entry.key === 'identity');
    if (identity?.kind !== 'atom' || identity.value !== 'asked')
        return null;
    const head = target.slots.find(entry => entry.key === 'concept' && entry.kind === 'string');
    return { kind: 'noun', role: slot.key, slot, reference: slot.value, node: target.id, noun: head?.value,
        constraints: target.slots.filter(entry => entry !== identity && entry !== head) };
}
