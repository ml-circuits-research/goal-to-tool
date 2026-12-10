import { checkSemanticGoal } from './semantic-goal.mjs';

const maxTurns = 1000;
const maxCharacters = 4 * 1024 * 1024;
const maxField = 1024 * 1024;

export function visibleHistory(source, engineTurns) {
    const rows = source();
    if (!Array.isArray(rows) || rows.length > maxTurns)
        throw new TypeError('Host history must return at most ' + maxTurns + ' turn records');
    const actualTurns = new Map(engineTurns.filter(turn => turn.status !== 'running').map(turn => [turn.order, turn]));
    const linked = new Set();
    let previous = 0;
    let characters = 0;
    function boundedText(value, label) {
        if (value === undefined) return '';
        if (typeof value !== 'string' || value.length > maxField || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))
            throw new TypeError('Invalid host history ' + label);
        characters += value.length;
        if (characters > maxCharacters) throw new TypeError('Host history exceeds its text budget');
        return value;
    }
    function circuit(value, label) {
        const text = boundedText(value, label);
        if (text && !checkSemanticGoal(text).ok) throw new TypeError('Invalid semantic-goal circuit in host history ' + label);
        return text;
    }
    return rows.flatMap(row => {
        if (!row || !Number.isSafeInteger(row.order) || row.order <= previous ||
            typeof row.status !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/u.test(row.status))
            throw new TypeError('Host history order must increase and every turn needs a status');
        previous = row.order;
        if (row.status === 'running') return [];
        if (row.engineTurn !== undefined && row.engineTurns !== undefined)
            throw new TypeError('Use engineTurn or engineTurns for a host history row');
        const linkedTurns = row.engineTurns ?? (row.engineTurn === undefined ? [] : [row.engineTurn]);
        if (!Array.isArray(linkedTurns) || linkedTurns.length > maxTurns)
            throw new TypeError('Invalid host history engineTurns');
        const records = linkedTurns.map((order, index) => {
            const turn = actualTurns.get(order);
            if (!turn || linked.has(order) || (index && order <= linkedTurns[index - 1]))
                throw new TypeError('Host history engineTurns must identify distinct completed engine turns in order');
            linked.add(order);
            return turn;
        });
        const engine = records.length === 1 ? records[0] : undefined;
        const text = boundedText(row.text, 'text');
        const original = circuit(row.original, 'original') || engine?.original || '';
        const effective = engine?.effective || circuit(row.effective, 'effective');
        return [{
            order: row.order, status: row.status, text, original, effective,
            observations: structuredClone(records.flatMap(turn => turn.observations ?? [])),
            exchanges: structuredClone(records.flatMap(turn => turn.exchanges ?? [])),
        }];
    });
}
