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
        const engine = actualTurns.get(row.engineTurn);
        if (row.engineTurn !== undefined && (!engine || linked.has(row.engineTurn)))
            throw new TypeError('Each host history engineTurn must identify a distinct completed engine turn');
        if (engine) linked.add(engine.order);
        const text = boundedText(row.text, 'text');
        const original = circuit(row.original, 'original') || engine?.original || '';
        const effective = engine?.effective || circuit(row.effective, 'effective');
        return [{
            order: row.order, status: row.status, text, original, effective,
            observations: structuredClone(engine?.observations ?? []),
            exchanges: structuredClone(engine?.exchanges ?? []),
        }];
    });
}
