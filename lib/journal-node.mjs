/** Local filesystem journal. One atomic checksummed SOP snapshot per execution. */
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { assertExecutionId, decodeCheckpoint, persistenceError } from './checkpoint.mjs';
import { serializeCircuit } from './sop.mjs';
export function createFileJournal(directory) {
    if (typeof directory !== 'string' || !directory)
        throw new TypeError('Journal directory is required');
    const root = resolve(directory), pathFor = id => join(root, assertExecutionId(id) + '.checkpoint.sop');
    async function load(executionId) {
        let text;
        try {
            text = await readFile(pathFor(executionId), 'utf8');
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return null;
            throw error;
        }
        const snapshot = await decodeCheckpoint(text, { executionId });
        return { generation: snapshot.generation, text };
    }
    return { kind: 'filesystem', durable: true, directory: root, load, async save(executionId, text, { expectedGeneration = 0 } = {}) {
            const decoded = await decodeCheckpoint(text, { executionId });
            if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0 || decoded.generation !== expectedGeneration + 1)
                throw persistenceError('Invalid checkpoint generation transition', 'CHECKPOINT_CONFLICT');
            await mkdir(root, { recursive: true });
            const destination = pathFor(executionId), lock = destination + '.lock', temporary = destination + '.' + randomUUID() + '.tmp';
            let guard, handle, committed = false;
            try {
                try {
                    guard = await open(lock, 'wx', 0o600);
                }
                catch (error) {
                    if (error.code === 'EEXIST')
                        throw persistenceError('Another journal writer holds this execution lock', 'CHECKPOINT_CONFLICT');
                    throw error;
                }
                await guard.writeFile(serializeCircuit([{ id: { $ref: 'lock' }, type: 'journal.lock', process: process.pid, execution: executionId }]));
                await guard.sync();
                const current = await load(executionId);
                if ((current?.generation ?? 0) !== expectedGeneration)
                    throw persistenceError('Checkpoint changed since it was read', 'CHECKPOINT_CONFLICT');
                handle = await open(temporary, 'wx', 0o600);
                await handle.writeFile(text, 'utf8');
                await handle.sync();
                await handle.close();
                handle = null;
                await rename(temporary, destination);
                committed = true;
                const folder = await open(root, 'r');
                try {
                    await folder.sync();
                }
                finally {
                    await folder.close();
                }
                return { generation: decoded.generation };
            }
            finally {
                if (handle)
                    await handle.close().catch(() => { });
                if (!committed)
                    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT')
                        throw error; });
                if (guard) {
                    await guard.close();
                    await unlink(lock);
                }
            }
        } };
}
