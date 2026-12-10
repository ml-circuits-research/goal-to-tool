import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {prepareReferenceIntents} from '../agenda-routing/reference.mjs';
import {conversationToolDefinitions} from '../../tools/index.mjs';
import {createCatalogFactReader} from './index.mjs';
import {focusedCatalogRequest} from './native-focus.mjs';
import {openNodeCatalogFacts} from './node.mjs';
import {pantheon} from './sources.mjs';

const text='Where was Ada Lovelace born?';
const semantic='@g semantic-goal.query concept="bear" tense=past theme=$name location=asked\n'+
    '@name semantic-goal.query name="Ada" name="Lovelace"';
test('a checked public catalog observation binds an exact record to a fresh native field goal', {
    skip:!process.env.SOP_PANTHEON_SQLITE,
},async()=>{
    const db=openNodeCatalogFacts(process.env.SOP_PANTHEON_SQLITE,{source:pantheon.name,revision:pantheon.revision});
    try {
        const source=await readFile(new URL('pantheon.sop',import.meta.url),'utf8');
        const routing=await readFile(new URL('../agenda-routing/policy.sop',import.meta.url),'utf8');
        const catalogFacts=createCatalogFactReader({source,open:()=>db});
        const setup=prepareReferenceIntents(conversationToolDefinitions,routing);
        const start=()=>createThinkingSession({...setup,context:{catalogFacts}});
        const session=start();
        const followup=focusedCatalogRequest({name:'Ada Lovelace',profile:pantheon.name,attribute:'occupation'});
        const isolated=await start().submitText(followup);
        assert.equal(isolated.status,'blocked',isolated.detail??isolated.cnlText);
        assert.equal(isolated.result.calls.length,0);
        const seed=await session.submitText(catalogFacts.lower(semantic,{text}));
        assert.equal(seed.status,'solved',seed.detail??seed.cnlText);
        const observed=seed.result.facts.find(row=>row.concept==='source-focus');
        assert.equal(observed.name,'Ada Lovelace');
        const continued=await session.submitText(followup);
        assert.equal(continued.status,'solved',continued.detail??continued.cnlText);
        assert.deepEqual(continued.result.calls.map(call=>call.tool),['knowledge.read-focused-source-field']);
        const read=continued.result.facts.find(row=>row.concept==='source-field'&&row.field==='occupation');
        assert.equal(read.textValue,'MATHEMATICIAN');
        assert.equal(read.record,observed.selector.$data.record);
        const mismatch=await session.submitText(focusedCatalogRequest({name:'Aristotle',attribute:'occupation'}));
        assert.equal(mismatch.status,'blocked',mismatch.detail);
        assert.equal(mismatch.result.calls.length,0);
    } finally {db.close();}
});
