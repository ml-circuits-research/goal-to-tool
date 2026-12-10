import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializeNativeFacts } from '../src/native-facts.mjs';
import { createHistoryExample } from '../examples/dialogue-history/register.mjs';

export async function loadDialogueHistoryInputs() {
  const names = ['catalog','interpretation','bindings','context','correction','count','recall-old','recall-current','recall-request','recall-rejected'];
  return Object.fromEntries(await Promise.all(names.map(async name => [name, await readFile(new URL('../examples/dialogue-history/' + name + '.sop', import.meta.url), 'utf8')])));
}
export async function runDialogueHistoryDemo(outputDirectory = resolve('runs/dialogue-history')) {
  const input = await loadDialogueHistoryInputs();
  const create = (name, options = {}) => createHistoryExample({ catalogText: input.catalog, interpretationText: input.interpretation, bindingText: input.bindings, contextText: input.context, sessionId: 'history_' + name, ...options });
  const cases = [];

  const counts = create('counts'), countResponses = [];
  countResponses.push(await counts.session.submit({ requestText: input.count }));
  counts.session.remember({ contextText: input.correction });
  countResponses.push(await counts.session.submit({ requestText: input.count }));
  countResponses.push(await counts.session.submit({ requestText: input['recall-old'] }));
  countResponses.push(await counts.session.submit({ requestText: input['recall-current'] }));
  cases.push({ name: '01-old-and-current', fixture: counts, responses: countResponses });

  const request = create('request'), requestResponses = [];
  const proposed = await request.session.submit({ requestText: input.count.replace('count-words', 'count-wrods') });
  if (!proposed.question) throw Error('The prior request must demonstrate a real clarification');
  requestResponses.push(await request.session.reply({ questionId: proposed.question.id, choice: 1 }));
  requestResponses.push(await request.session.submit({ requestText: input['recall-request'] }));
  cases.push({ name: '02-original-and-effective-request', fixture: request, responses: requestResponses });

  const rejected = create('rejected', { corruptFirstCount: true }), rejectedResponses = [];
  rejectedResponses.push(await rejected.session.submit({ requestText: input.count }));
  rejectedResponses.push(await rejected.session.submit({ requestText: input['recall-rejected'] }));
  rejectedResponses.push(await rejected.session.submit({ requestText: input.count }));
  cases.push({ name: '03-rejected-is-not-evidence', fixture: rejected, responses: rejectedResponses });

  for (const item of cases) {
    const folder = resolve(outputDirectory, item.name);
    await mkdir(folder, { recursive: true });
    await writeFile(resolve(folder, 'session.sop'), item.fixture.session.exportText());
    for (const [index, response] of item.responses.entries()) {
      const prefix = 'turn-' + (index + 1), result = response.result;
      await writeFile(resolve(folder, prefix + '-response.sop'), response.responseText);
      if (!result) continue;
      await Promise.all([
        writeFile(resolve(folder, prefix + '-report.sop'), result.reportText),
        writeFile(resolve(folder, prefix + '-progress.sop'), result.progressText),
        writeFile(resolve(folder, prefix + '-facts.sop'), serializeNativeFacts(result.facts ?? [], { catalog: item.fixture.catalog })),
        ...result.plans.map((plan, at) => writeFile(resolve(folder, prefix + '-plan-' + (at + 1) + '.sop'), plan.text)),
        ...result.observations.map((observation, at) => writeFile(resolve(folder, prefix + '-observation-' + (at + 1) + '.sop'), observation.text)),
      ]);
    }
  }
  return { cases, outputDirectory };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { cases } = await runDialogueHistoryDemo(process.argv[2] ? resolve(process.argv[2]) : undefined);
  for (const item of cases) process.stdout.write(item.name + ': ' + item.responses.map(response => response.status).join(', ') + '\n');
  const expected = [['solved','solved','solved','solved'], ['solved','solved'], ['invalid_observation','tool_stopped','solved']];
  if (cases.some((item, index) => item.responses.some((response, at) => response.status !== expected[index][at]))) process.exitCode = 1;
}
