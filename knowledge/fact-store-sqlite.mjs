/** Node SQLite backend and filesystem lifecycle. */
import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createSqliteFactStore } from './sqlite-core.mjs';

export async function openSqliteFactStore({ path, ...options }) {
    if (typeof path !== 'string' || !path) throw new TypeError('A SQLite path is required');
    if (path !== ':memory:') await mkdir(dirname(path), { recursive: true });
    const db = new DatabaseSync(path);
    try {
        return createSqliteFactStore(db, options);
    } catch (error) {
        db.close();
        throw error;
    }
}
