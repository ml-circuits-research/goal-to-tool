import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openNodeCatalogFacts} from './node.mjs';
import {openBrowserCatalogFacts} from './browser.mjs';
import {compileCatalogRead} from './index.mjs';
import {catalogFactPolicies,geonamesCities} from './sources.mjs';
const policy=()=>Promise.all(catalogFactPolicies.map(name=>readFile(new URL(name,import.meta.url),'utf8'))).then(rows=>rows.join('\n'));

test('source qualification is an independent typed obligation and counts preserve role',async()=>{
    const project=compileCatalogRead(await policy());
    const what='What is the population of Paris in France?';
    const scoped='@g semantic-goal.query concept="population" possessor="Paris" location="France"';
    assert.equal(project(scoped,what)?.scope,'France');
    assert.equal(project(scoped.replace('France','Germany'),what),null);
    assert.equal(project(scoped+' time="past"',what),null);
    const count='@g semantic-goal.query concept="live" tense=present agent=$who location=$where\n'+
        '@who semantic-goal.query concept="person" quantity=asked\n@where semantic-goal.query name="Santo" name="Domingo"';
    assert.equal(project(count,'How many people live in Santo Domingo?')?.attribute,'population');
    assert.equal(project(count.replace('concept="person"','concept="visitor"'),'How many visitors live in Santo Domingo?'),null);
    assert.equal(project(count.replace('quantity=asked','quantity=3'),'How many people live in Santo Domingo?'),null);
    assert.equal(project('@g semantic-goal.query concept="population" possessor="Paris"',
        'What is the current population of Paris?'),null);
    assert.equal(project('@g semantic-goal.query concept="population" possessor="Paris"',
        'What is the population of Paris and the weather tomorrow?'),null);
});

test('native and WASM give identical source-bound results for 256 distinct city records', {
    skip:!process.env.SOP_GEONAMES_SQLITE||!process.env.SOP_GEONAMES_RAW
},async()=>{
    const db=process.env.SOP_GEONAMES_SQLITE;
    const source={source:geonamesCities.name,revision:geonamesCities.revision};
    const checkout=pathToFileURL(resolve(process.env.SOP_GEONAMES_RAW)+'/');
    const world=await import(new URL('tools/import/geonames-cities.mjs',checkout));
    const folder=new URL('sources/geonames-cities-2026-12-10/raw/',checkout);
    const cities=world.parseCities(await readFile(new URL('cities15000.txt',folder)));
    const countries=new Map(world.parseCountries(await readFile(new URL('countryInfo.txt',folder)))
        .map(record=>[record.country_code,record]));
    const digest=row=>createHash('sha256').update('geonames-parity-v1/'+row.geoname_id).digest('hex');
    const rows=cities.filter(row=>row.name.length<=220).map(row=>({row,hash:digest(row)}))
        .sort((a,b)=>a.hash.localeCompare(b.hash)).slice(0,256).map(record=>record.row);
    const native=openNodeCatalogFacts(db,source);
    const wasm=await openBrowserCatalogFacts({database:await readFile(db+'.gz'),wasmBinary:await readFile(
        new URL('../../node_modules/sql.js/dist/sql-wasm-browser.wasm',import.meta.url))},source);
    try {
        assert.deepEqual(native.accounting,wasm.accounting);
        for(const row of rows) {
            const projected=world.cityProjection(row,countries.get(row.country_code));
            for(const attribute of geonamesCities.fields) {
                const input={entity:row.name,attribute,record:row.geoname_id};
                const found=native.lookup(input);
                assert.deepEqual(found,wasm.lookup(input));
                assert.equal(found.entity.id,row.geoname_id);
                assert.equal(found.values?.[0]?.value,projected[attribute]);
                assert.equal(found.citations[0].id,row.geoname_id);
            }
        }
        for(const resolver of [native,wasm]) {
            assert.equal(resolver.lookup({entity:'Santa Cruz',attribute:'population'}).candidates.length,0);
            assert.equal(resolver.lookup({entity:'Santa Cruz',attribute:'population',scope:'Aruba'}).entity.id,'3577102');
            assert.equal(resolver.lookup({entity:'Paris',attribute:'population',scope:'France'}).entity.id,'2988507');
            assert.equal(resolver.lookup({entity:'Paris',attribute:'population',scope:'France',record:'4717560'}).status,'not-found');
            assert.equal(resolver.lookup({entity:'Paris',attribute:'population',scope:'Madagascar'}).status,'not-found');
        }
    } finally {native.close();wasm.close();}
});
