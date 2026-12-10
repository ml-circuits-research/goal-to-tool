import { readFile } from 'node:fs/promises';
import { loadNodeFunctions } from '../../tools/tool-bindings-node.mjs';
import { createBoundInvoker, inspectToolBindings } from '../../tools/tool-bindings.mjs';
import { createValueWriter, emitSemantic } from '../../lib/values.mjs';

export async function registerAvailabilityTools(catalog, { replacements = {} } = {}) {
  const module = new URL('./source/interval-tools.mjs', import.meta.url);
  const functions = await loadNodeFunctions(['mergeWindows', 'earliestSlot', 'renderSlot']
    .map(name => ({ target: name, module, export: name })));
  for (const [name, implementation] of Object.entries(replacements)) functions.set(name, implementation);
  const bindingText = await readFile(new URL('./bindings.sop', import.meta.url), 'utf8');
  const options = { catalog, bindingText, functions };
  return { invoke: createBoundInvoker(options), inspection: inspectToolBindings(options), functions };
}

export function availabilityRequest(windows, duration) {
  const writer = createValueWriter('windows');
  const theme = writer.lower('theme', windows);
  const quantity = writer.lower('quantity', duration);
  return emitSemantic([
    { id: { $ref: 'answer' }, type: 'semantic-goal.task', concept: 'answer-earliest-slot', agent: 'assistant', theme, quantity },
    ...writer.wires,
  ]);
}
