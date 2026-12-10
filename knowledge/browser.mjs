import initializeSqlite from 'sql.js/dist/sql-wasm-browser.js';
import { createSqliteFactStore } from './sqlite-core.mjs';

export * from './index.mjs';

let defaultSqlite;
export async function openBrowserSqliteFactStore({ database, wasmUrl, wasmBinary, ...options } = {}) {
    const initialize = () => initializeSqlite({
        ...(wasmBinary ? { wasmBinary } : {}),
        locateFile: () => String(wasmUrl ?? new URL('./sql-wasm-browser.wasm', import.meta.url)),
    });
    const sqlite = await (wasmUrl || wasmBinary ? initialize() : defaultSqlite ??= initialize().catch(error => {
        defaultSqlite = undefined;
        throw error;
    }));
    const db = new sqlite.Database(database);
    let closed = false;
    const driver = {
        exec: text => db.exec(text),
        prepare(sql) {
            function* iterate(...values) {
                const statement = db.prepare(sql);
                try {
                    statement.bind(values);
                    while (statement.step()) yield statement.getAsObject();
                } finally {
                    statement.free();
                }
            }
            return {
                iterate,
                get(...values) {
                    for (const row of iterate(...values)) return row;
                },
                all: (...values) => [...iterate(...values)],
                run: (...values) => db.run(sql, values),
            };
        },
        close() {
            db.close();
            closed = true;
        },
    };
    try {
        const store = createSqliteFactStore(driver, options);
        return {
            ...store,
            exportDatabase() {
                if (closed) throw new Error('Fact store is closed');
                const bytes = db.export();
                db.exec('PRAGMA foreign_keys=ON');
                return bytes;
            },
        };
    } catch (error) {
        driver.close();
        throw error;
    }
}
