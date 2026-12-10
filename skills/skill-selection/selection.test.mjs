import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { zipSync } from 'fflate';
import { parseSop } from '../../lib/sop.mjs';
import { conversationToolDefinitions } from '../../tools/conversation-tools.mjs';
import { createSkillGrounder } from '../../tools/skill-grounder.mjs';
import { createSkillSuggester, loadSkillSelectionZip } from './index.mjs';

const read = name => readFile(new URL(name, import.meta.url));
test('the archived calibration declines promotion and proposals require separate symbolic confirmation', async () => {
    const model = await loadSkillSelectionZip(zipSync({ 'model.sop': await read('model.sop') }));
    assert.equal(model.enabled, false);
    const corpus = parseSop((await read('examples.sop')).toString('utf8')).wires;
    const goal = corpus.find(row => row.id.$ref === 'memory_list_facts_test_0').sop;
    const ground = createSkillGrounder({ definitions: conversationToolDefinitions,
        catalogText: String(await read('../../catalog/default/skills.sop')) + String(await read('../../knowledge/capability-skills.sop')) });
    assert.equal(createSkillSuggester({ model, ground }).suggest(goal).status, 'unmatched');
    const experiment = createSkillSuggester({ model: { ...model, enabled: true }, ground });
    const suggestion = experiment.suggest(goal);
    assert.equal(suggestion.status, 'needs_confirmation');
    assert.equal(suggestion.tool, 'memory.list-facts');
    assert.equal(suggestion.requestText, undefined);
    assert.equal(experiment.confirm(structuredClone(suggestion)).status, 'unmatched');
    assert.equal(experiment.confirm(suggestion).status, 'grounded');
    assert.equal(experiment.confirm(suggestion).status, 'unmatched');
});
