import {gunzipSync} from 'fflate';
import initializeSqlite from 'sql.js/dist/sql-wasm-browser.js';
import {makeVocabularyReader} from './read.mjs';

const databaseLimit=16*1024*1024;
export function sqliteVocabularyBytes(input,maxBytes=databaseLimit) {
    const bytes=input instanceof Uint8Array?input:new Uint8Array(input??0);
    if(bytes.length<18||bytes.length>maxBytes) throw Error('Invalid Schema.org SQLite size');
    if(bytes[0]!==0x1f||bytes[1]!==0x8b) return bytes;
    const rawSize=new DataView(bytes.buffer,bytes.byteOffset+bytes.length-4,4).getUint32(0,true);
    if(rawSize<100||rawSize>maxBytes) throw Error('Invalid Schema.org gzip output size');
    return gunzipSync(bytes,{out:new Uint8Array(rawSize)});
}
let initializer;
export async function openReadonlySqliteDriver({database,wasmUrl,wasmBinary,maxDatabaseBytes=databaseLimit}={}) {
    const bytes=sqliteVocabularyBytes(database,maxDatabaseBytes);
    if(bytes.length<100) throw Error('Invalid Schema.org SQLite size');
    initializer??=initializeSqlite({...wasmBinary&&{wasmBinary},
        locateFile:()=>String(wasmUrl??new URL('./sql-wasm-browser.wasm',import.meta.url))})
        .catch(error=>{initializer=undefined;throw error;});
    const sqlite=await initializer;
    const db=new sqlite.Database(bytes);
    db.exec('PRAGMA query_only=ON');
    return {
        prepare(sql) {
            const statement=db.prepare(sql);
            function all(...values) {
                try {
                    statement.bind(values);
                    const results=[];
                    while(statement.step()) results.push(statement.getAsObject());
                    return results;
                } finally { statement.reset(); }
            }
            return {all,get:(...params)=>all(...params)[0]};
        },
        close:()=>db.close()
    };
}
export async function openBrowserSchemaVocabulary(options) {
    const driver=await openReadonlySqliteDriver(options);
    try {return makeVocabularyReader(driver);}
    catch(error) {driver.close();throw error;}
}

export {readSchemaVocabularyZip} from './zip.mjs';
