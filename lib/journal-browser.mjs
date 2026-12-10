/** Transactional browser journal; stores SOP text in IndexedDB, without Node dependencies. */
import { assertExecutionId, decodeCheckpoint, persistenceError } from './checkpoint.mjs';
export function createIndexedDBJournal({ name = 'sop-symbolic-react-v3', indexedDB = globalThis.indexedDB } = {}) {
    if (!indexedDB?.open)
        throw new TypeError('IndexedDB is unavailable');
    let database;
    async function open() {
        if (!database)
            database = new Promise((resolve, reject) => {
                const request = indexedDB.open(name, 1);
                request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('checkpoints'))
                    request.result.createObjectStore('checkpoints', { keyPath: 'executionId' }); };
                request.onsuccess = () => { request.result.onversionchange = () => request.result.close(); resolve(request.result); };
                request.onerror = () => reject(request.error);
                request.onblocked = () => reject(persistenceError('IndexedDB upgrade is blocked'));
            });
        return database;
    }
    async function load(executionId) {
        assertExecutionId(executionId);
        const db = await open();
        const row = await new Promise((resolve, reject) => { const transaction = db.transaction('checkpoints', 'readonly'), request = transaction.objectStore('checkpoints').get(executionId); let value; request.onsuccess = () => { value = request.result; }; transaction.oncomplete = () => resolve(value); transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error ?? persistenceError('IndexedDB read aborted')); });
        if (!row)
            return null;
        const checked = await decodeCheckpoint(row.text, { executionId });
        if (checked.generation !== row.generation)
            throw persistenceError('IndexedDB checkpoint metadata mismatch');
        return { generation: row.generation, text: row.text };
    }
    return { kind: 'indexeddb', durable: true, load, async save(executionId, text, { expectedGeneration = 0 } = {}) {
            const decoded = await decodeCheckpoint(text, { executionId });
            if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0 || decoded.generation !== expectedGeneration + 1)
                throw persistenceError('Invalid checkpoint generation transition', 'CHECKPOINT_CONFLICT');
            const db = await open();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction('checkpoints', 'readwrite', { durability: 'strict' }), store = transaction.objectStore('checkpoints'), request = store.get(executionId);
                let conflict;
                request.onsuccess = () => { if ((request.result?.generation ?? 0) !== expectedGeneration) {
                    conflict = persistenceError('Checkpoint changed since it was read', 'CHECKPOINT_CONFLICT');
                    transaction.abort();
                    return;
                } store.put({ executionId, text, generation: decoded.generation }); };
                transaction.oncomplete = () => resolve({ generation: decoded.generation });
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(conflict ?? transaction.error ?? persistenceError('IndexedDB write aborted'));
            });
        }, async close() { if (database)
            (await database).close(); database = null; } };
}
