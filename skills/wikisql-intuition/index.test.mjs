import assert from 'node:assert/strict';
import {test} from 'node:test';
import {candidatePlans,featureCount,lowerCandidate,wikiTable} from './index.mjs';
import {structuredTableTools,tableIntentRouting} from '../structured-table/index.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';

const raw={id:'table-original',header:['Curator Name','Country','Start Year'],types:['text','text','real'],
    rows:[['Ada Roe','Canada',1993],['Mira Vale','Armenia',1996]]};
const reading={goals:['@g semantic-goal.query concept="curator" possessor="Armenia"']};

test('a witnessed typed value supports a bounded plan through the existing native provider',async()=>{
    const {table}=await wikiTable(raw);
    const {candidates}=candidatePlans(reading,'Who was the curator in Armenia?',table);
    const target=candidates.find(candidate=>candidate.column==='wikisql-field-1'&&candidate.filter.column==='wikisql-field-2');
    assert.equal(target.features.length,featureCount);
    assert.deepEqual(target.filter,{column:'wikisql-field-2',equals:'Armenia'});
    const projected=lowerCandidate(target,table);
    assert.notEqual(projected.projectedSemanticGoal,reading.goals[0]);
    const compiled=installIntentRoles(buildToolCatalog(structuredTableTools),tableIntentRouting());
    const session=createThinkingSession({compiled,definitions:structuredTableTools,context:{table}});
    const outcome=await session.submitText(projected.requestText);
    assert.equal(outcome.status,'solved');
    assert.equal(outcome.observation.epistemic,'entailed');
    assert.equal(outcome.observation.evidence[0].version,table.version);
    assert.equal(outcome.observation.evidence[0].value,'Mira Vale');
});
test('ambiguous schema, unsupported scalar and explicit comparison fail closed',async()=>{
    assert.equal((await wikiTable({...raw,header:['Name','Name','Date']})).reason,'ambiguous-or-unusable-schema');
    assert.equal((await wikiTable({...raw,rows:[['A','B',13.5]]})).reason,'unsupported-scalar');
    const {table}=await wikiTable(raw);
    assert.equal(candidatePlans(reading,'Who was the curator before the earliest year?',table).candidates.length,0);
    const {candidates}=candidatePlans(reading,'Who was the curator in Canada?',table);
    assert.ok(candidates.every(candidate=>candidate.filter?.equals!=='Armenia'));
});
