import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileCatalogRead} from './index.mjs';
import {openNodeCatalogFacts} from './node.mjs';
import {openBrowserCatalogFacts} from './browser.mjs';
import {pantheon} from './sources.mjs';

test('strict frame projection requires the full original meaning',async()=>{
    const project=compileCatalogRead(await readFile(new URL('pantheon.sop',import.meta.url),'utf8'));
    const circuit='@g semantic-goal.query concept="bear" tense=past theme=$name location=asked\n'+
        '@name semantic-goal.query name="Ada" name="Lovelace"';
    assert.equal(project(circuit,'Where was Ada Lovelace born?').attribute,'birthplace');
    assert.equal(project(circuit,'Where was Ada Lovelace born and buried?'),null);
    assert.equal(project(circuit,'Where was Augusta Ada King born?'),null);
    assert.equal(project(circuit.replace('location=asked',''), 'Where was Ada Lovelace born?'),null);
    assert.equal(project(circuit.replace('tense=past','tense=past polarity=negative'),
        'Where was Ada Lovelace born?'),null);
});
test('the same compressed distribution yields exact native and WASM records', {skip:!process.env.SOP_PANTHEON_SQLITE},async()=>{
    const base=process.env.SOP_PANTHEON_SQLITE;
    const profile={source:pantheon.name,revision:pantheon.revision};
    const native=openNodeCatalogFacts(base,profile);
    const wasm=await openBrowserCatalogFacts({database:await readFile(base+'.gz'),wasmBinary:await readFile(
        join(fileURLToPath(new URL('../../node_modules/sql.js/dist/',import.meta.url)),'sql-wasm-browser.wasm'))},profile);
    try {
        assert.deepEqual(native.accounting,wasm.accounting);
        for(const selector of [
            {entity:'Ada Lovelace',attribute:'birthplace'},
            {entity:'Aristotle',attribute:'birth_year'},
            {entity:'Andrew Johnson',attribute:'occupation'},
            {entity:'Andrew Johnson',attribute:'occupation',record:'1168272'},
            {entity:'Andrew Johnson',attribute:'occupation',record:'974'},
            {entity:'Invented Absent Person',attribute:'birthplace'}
        ])assert.deepEqual(native.lookup(selector),wasm.lookup(selector));
        assert.equal(native.lookup({entity:'Ada Lovelace',attribute:'birthplace'}).values[0].value,'London');
        assert.equal(native.lookup({entity:'Andrew Johnson',attribute:'occupation',record:'974'}).status,'not-found');
    } finally {native.close(); wasm.close();}
});
