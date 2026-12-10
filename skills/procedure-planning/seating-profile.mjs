// The host selects a local workspace explicitly. This profile only projects a
// witnessed imperative into the published table-setting goal for that workspace.
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';

const wordNumbers = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
const sentence = /^(?:please )?set (?:a|the) table(?: for (\d{1,3}|[a-z]+))? in (?:the|this) ([a-z ]+)[.]?$/iu;
const slot = (wire, type, keys) => wire?.type === 'semantic-goal.' + type &&
    wire.slots.length === keys.length && keys.every(key => Object.hasOwn(wire.attrs, key));

export function groundSeatingProcedure(sop, {text, worldNames} = {}) {
    if (typeof text !== 'string' || text.length > 160 || typeof sop !== 'string' || sop.length > 4096)
        return null;
    const surface = sentence.exec(text.trim().toLowerCase().replace(/\s+/gu, ' '));
    if (!surface || !worldNames?.includes(surface[2])) return null;
    const semantic = checkSemanticGoal(sop);
    if (!semantic.ok) return null;
    const wires = new Map(semantic.wires.map(wire => [wire.id, wire]));
    const jump = value => wires.get(value?.$ref);
    const root = wires.get(semantic.root);
    if (root?.attrs.concept !== 'set' || root.attrs.agent !== 'assistant') return null;
    const raw = surface[1];
    const written = raw && /^\d+$/u.test(raw);
    let where, count;
    if (!raw || written) {
        if (!slot(root, 'task', ['concept','agent','theme','location'])) return null;
        where = jump(root.attrs.location);
        if (!raw) {
            if (root.attrs.theme !== 'table' || wires.size !== 2) return null;
        } else {
            const table = jump(root.attrs.theme);
            if (!slot(table, 'task', ['concept','theme']) || table.attrs.concept !== 'table' ||
                table.attrs.theme !== Number(raw) || wires.size !== 3) return null;
            count = Number(raw);
        }
    } else {
        if (!slot(root, 'task', ['concept','agent','theme']) || wires.size !== 4) return null;
        const table = jump(root.attrs.theme);
        if (!slot(table, 'task', ['concept','purpose']) || table.attrs.concept !== 'table') return null;
        const cardinal = jump(table.attrs.purpose);
        if (!slot(cardinal, 'query', ['concept','location']) || cardinal.attrs.concept !== raw) return null;
        where = jump(cardinal.attrs.location);
        count = wordNumbers.indexOf(raw);
        if (count < 0) return null;
    }
    if (!slot(where, 'query', ['concept','property']) ||
        where.attrs.property + ' ' + where.attrs.concept !== surface[2]) return null;
    return {act:'make', roles:{kind:'table setting', ...(count !== undefined && {number:count})}};
}
