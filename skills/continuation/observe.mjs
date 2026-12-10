import { readFile } from 'node:fs/promises';
import { createThinkingSession } from '../../lib/thinking-session.mjs';
import { parseSop, serializeCircuit } from '../../lib/sop.mjs';
import { createSkillGrounder } from '../../tools/skill-grounder.mjs';
import { cognitiveRequest } from '../../tools/default/catalog.mjs';
import { createContinuationGrounder } from './index.mjs';

const demo = new URL('../../../nlu-demo/', import.meta.url);
const { createNodePipeline } = await import(new URL('scripts/node-pipeline.mjs', demo));
const { createLanguage } = await import(new URL('docs/language.mjs', demo));
const resources = { readers: new Map() };
createNodePipeline({ resources });
const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const chat = createThinkingSession({ sessionId: 'continuation_observed' });
const ground = createSkillGrounder({ catalogText: await read('../../catalog/default/skills.sop') });
const stage = createContinuationGrounder({ catalog: chat.registered.catalog, ground });
const tool = 'math.statistics.describe';
const plan = { tool, requestText: cognitiveRequest(tool, { values: [1, 3, 5] }) };
stage.observe({ plan, response: await chat.submitText(plan.requestText) });

const rows = [];
for (const row of parseSop(await read('observed.sop')).wires) {
    const reader = await createLanguage('brainvss', resources);
    try {
        const reading = await reader.read(row.text);
        const goal = reading.goals.map(goal => goal.sop).join('\n\n');
        const result = stage.ground(goal, { syntax: reading.syntax, text: row.text });
        rows.push({ ...row, syntax: reading.syntax.join('\n\n'), goal, status: result.status,
            detail: result.reason ?? JSON.stringify(result.evidence.value) });
    } finally {
        await reader.close();
    }
}
process.stdout.write(serializeCircuit(rows));
