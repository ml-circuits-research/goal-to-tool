import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';
import {createCatalogFactReader} from './index.mjs';
import {declareFocusedCatalog,focusedCatalogRequest,focusedCatalogTool,namedCatalogTool,readCatalogGoalResult} from './native-focus.mjs';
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
        const catalogFacts=createCatalogFactReader({source,open:()=>db});
        const definitions=[
            {...namedCatalogTool,name:'public.open',cost:4},
            {...namedCatalogTool,name:'public.obtain',cost:1},
            {...focusedCatalogTool,name:'public.complete',cost:4},
            {...focusedCatalogTool,name:'public.follow',cost:1},
        ].map(semanticTool);
        const goals=await readFile(new URL('native-goals.sop',import.meta.url),'utf8');
        const setup={definitions,compiled:declareFocusedCatalog(buildToolCatalog(definitions),goals)};
        const start=()=>createThinkingSession({...setup,context:{catalogFacts}});
        const session=start();
        const followup=focusedCatalogRequest({name:'Ada Lovelace',profile:pantheon.name,attribute:'occupation',turn:2});
        const isolated=await start().submitText(followup);
        assert.equal(isolated.status,'blocked',isolated.detail??isolated.cnlText);
        assert.equal(isolated.result.calls.length,0);
        catalogFacts.beginTurn(1);
        const seed=await session.submitText(catalogFacts.lower(semantic,{text,native:true}));
        assert.equal(seed.status,'solved',seed.detail??seed.cnlText);
        assert.deepEqual(seed.result.calls.map(call=>call.tool),['public.obtain']);
        assert.match(readCatalogGoalResult(seed)?.summary,/birthplace of Ada Lovelace: London/u);
        const observed=seed.result.facts.find(row=>row.concept==='source-focus');
        assert.equal(observed.name,'ada lovelace');
        catalogFacts.beginTurn(2);
        const continued=await session.submitText(followup);
        assert.equal(continued.status,'solved',continued.detail??continued.cnlText);
        assert.deepEqual(continued.result.calls.map(call=>call.tool),['public.follow']);
        assert.match(readCatalogGoalResult(continued)?.summary,/occupation of Ada Lovelace: MATHEMATICIAN/u);
        const read=continued.result.facts.find(row=>row.concept==='source-field'&&row.field==='occupation');
        assert.equal(read.textValue,'MATHEMATICIAN');
        assert.equal(read.record,observed.selector.$data.record);
        catalogFacts.beginTurn(3);
        const mismatch=await session.submitText(focusedCatalogRequest({name:'Aristotle',attribute:'occupation',turn:3}));
        assert.equal(mismatch.status,'blocked',mismatch.detail);
        assert.equal(mismatch.result.calls.length,0);
        catalogFacts.beginTurn(4);
        const stale=await session.submitText(focusedCatalogRequest({name:'Ada Lovelace',attribute:'occupation',turn:4}));
        assert.equal(stale.status,'blocked');
        assert.equal(stale.result.calls.length,0);
    } finally {db.close();}
});

test('an echoed property retains a checked prior field premise and rejects a mismatched receipt', {
    skip:!process.env.SOP_GEONAMES_SQLITE,
},async()=>{
    const {geonamesCities}=await import('./sources.mjs');
    const db=openNodeCatalogFacts(process.env.SOP_GEONAMES_SQLITE,{source:geonamesCities.name,revision:geonamesCities.revision});
    try {
        const source=await readFile(new URL('geonames.sop',import.meta.url),'utf8');
        const grammar=(await Promise.all(['../source-dialogue-grammar/grammar/pronouns.sop','reference-forms.sop']
            .map(path=>readFile(new URL(path,import.meta.url),'utf8')))).join('\n');
        const catalogFacts=createCatalogFactReader({source,open:()=>db,referenceGrammar:grammar});
        const definitions=[namedCatalogTool,focusedCatalogTool].map(semanticTool);
        const goals=await readFile(new URL('native-goals.sop',import.meta.url),'utf8');
        const session=createThinkingSession({definitions,compiled:declareFocusedCatalog(buildToolCatalog(definitions),goals),
            context:{catalogFacts}});
        catalogFacts.beginTurn(1);
        const seed='@g semantic-goal.query concept="population" possessor="Paris" location="France"';
        assert.equal((await session.submitText(catalogFacts.lower(seed,
            {text:'What is the population of Paris in France?',native:true}))).status,'solved');
        catalogFacts.beginTurn(2);
        const syntax=[], text='What is its time zone?';
        const goal='@g semantic-goal.query concept="zone" property="time" possessor=$old\n'+
            '@old semantic-goal.query concept="population" possessor="Paris"';
        const lowered=catalogFacts.lowerFocused(goal,{text,syntax,turn:2});
        assert.equal(lowered.evidence.catalogFocus.previousField,'population');
        const unsupported=catalogFacts.lowerFocused(goal.replace('concept="population"','concept="country"'),{text,syntax,turn:2});
        const missing=await session.submitText(unsupported.requestText);
        assert.equal(missing.status,'blocked');
        assert.equal(missing.result.calls.length,0);
        assert.equal(catalogFacts.lowerFocused(goal+' location="France"',{text,syntax,turn:2}),null);
        const verified=await session.submitText(lowered.requestText);
        assert.equal(verified.status,'solved');
        assert.equal(readCatalogGoalResult(verified).value.citations[0].id,'2988507');
        assert.equal(verified.result.facts.find(row=>row.concept==='source-field'&&row.field==='timezone').textValue,'Europe/Paris');
    } finally {db.close();}
});
