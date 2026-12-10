/** Real local SQL transactions, not a simulated world. Test ledger; no financial network. */
import { DatabaseSync } from 'node:sqlite';
import { makeNativeObservation } from './native-facts.mjs';
export function openLedger(path) {
    const db = new DatabaseSync(path);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,balance INTEGER NOT NULL,version INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS credits(tx TEXT PRIMARY KEY,account TEXT NOT NULL,amount INTEGER NOT NULL);');
    const account = id => { const r = db.prepare('SELECT * FROM accounts WHERE id=?').get(id); return r ? { concept: 'account', accountId: r.id, balance: r.balance, version: r.version } : null; };
    const receipt = (tx, id, amount) => ({ concept: 'credit', transactionId: tx, accountId: id, amount, status: 'posted' });
    const observation = (call, outcome, facts = []) => makeNativeObservation({ operation: call.operation, tool: call.tool.name, outcome, facts });
    async function invoke(call) {
        const { args, tool } = call;
        if (tool.handler === 'ledger.inspect') {
            const fact = account(args.accountId);
            return observation(call, fact ? 'ok' : 'missing', fact ? [fact] : []);
        }
        if (tool.handler !== 'ledger.post')
            throw Error('Unknown SQL adapter handler');
        const { transactionId, accountId, amount, expectedVersion } = args;
        if (!Number.isSafeInteger(amount) || amount <= 0)
            return observation(call, 'rejected');
        db.exec('BEGIN IMMEDIATE');
        try {
            const previous = db.prepare('SELECT * FROM credits WHERE tx=?').get(transactionId);
            if (previous) {
                db.exec('COMMIT');
                return previous.account === accountId && previous.amount === amount ? observation(call, 'ok', [receipt(transactionId, accountId, amount)]) : observation(call, 'rejected');
            }
            const row = account(accountId);
            if (!row) {
                db.exec('ROLLBACK');
                return observation(call, 'rejected');
            }
            if (row.version !== expectedVersion) {
                db.exec('ROLLBACK');
                return observation(call, 'conflict', [row]);
            }
            if (!Number.isSafeInteger(row.balance + amount)) {
                db.exec('ROLLBACK');
                return observation(call, 'rejected');
            }
            db.prepare('UPDATE accounts SET balance=balance+?,version=version+1 WHERE id=? AND version=?').run(amount, accountId, expectedVersion);
            db.prepare('INSERT INTO credits VALUES(?,?,?)').run(transactionId, accountId, amount);
            db.exec('COMMIT');
            return observation(call, 'ok', [receipt(transactionId, accountId, amount)]);
        }
        catch (error) {
            try {
                db.exec('ROLLBACK');
            }
            catch { }
            throw error;
        }
    }
    return { invoke, seed: (id, balance) => db.prepare('INSERT OR IGNORE INTO accounts VALUES(?,?,1)').run(id, balance), account, externalRevision: id => db.prepare('UPDATE accounts SET version=version+1 WHERE id=?').run(id), count: () => db.prepare('SELECT COUNT(*) AS n FROM credits').get().n, close: () => db.close() };
}
