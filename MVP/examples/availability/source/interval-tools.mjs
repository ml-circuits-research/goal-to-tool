/** Existing ordinary application code. Integer times are minutes after midnight. */
export function mergeWindows(windows) {
    if (!Array.isArray(windows)) return {kind: 'invalid', reason: 'windows-must-be-list'};
    const rows = [];
    for (const window of windows) {
        if (!window || !Number.isSafeInteger(window.begin) || !Number.isSafeInteger(window.finish) || window.begin < 0 || window.finish > 1440 || window.begin >= window.finish)
            return {kind: 'invalid', reason: 'invalid-window'};
        rows.push({begin: window.begin, finish: window.finish});
    }
    rows.sort((a,b) => a.begin - b.begin || a.finish - b.finish);
    const merged = [];
    for (const row of rows) {
        const last = merged.at(-1);
        if (last && row.begin <= last.finish) last.finish = Math.max(last.finish, row.finish);
        else merged.push(row);
    }
    return {kind: 'ok', windows: merged, minutesTotal: merged.reduce((total,w) => total+w.finish-w.begin,0)};
}

export function earliestSlot(windows, duration) {
    if (!Number.isSafeInteger(duration) || duration <= 0 || duration > 1440)
        return {kind: 'invalid', reason: 'invalid-duration'};
    if (!Array.isArray(windows)) return {kind: 'invalid', reason: 'windows-must-be-list'};
    let previousFinish = -1;
    for (const window of windows) {
        if (!window || !Number.isSafeInteger(window.begin) || !Number.isSafeInteger(window.finish) || window.begin < 0 || window.finish > 1440 || window.begin >= window.finish)
            return {kind: 'invalid', reason: 'invalid-window'};
        if (window.begin <= previousFinish) return {kind: 'invalid', reason: 'windows-not-normalized'};
        previousFinish = window.finish;
    }
    const found = windows.find(window => window.finish-window.begin >= duration);
    return found ? {kind: 'chosen', begin: found.begin, finish: found.begin+duration} : {kind: 'none'};
}

export function renderSlot(begin, finish) {
    if (![begin,finish].every(Number.isSafeInteger) || begin < 0 || finish > 1440 || begin >= finish)
        throw new RangeError('A slot must be within the day and have positive duration');
    const time = value => String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
    return 'The earliest available slot is from '+time(begin)+' to '+time(finish)+'.';
}
