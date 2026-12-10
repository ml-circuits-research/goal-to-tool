import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createBoundInvoker, inspectToolBindings } from '../../tools/tool-bindings.mjs';
import { loadNodeFunctions, createNodeCommand } from '../../tools/tool-bindings-node.mjs';

export async function registerMaintenanceTools(catalog) {
  const module = new URL('./maintenance-tools.mjs', import.meta.url);
  const functions = await loadNodeFunctions(['serviceCost', 'compareCost', 'answerText', 'eligibilityText'].map(name => ({ target: name, module, export: name })));
  const commands = new Map([['quote-cli', createNodeCommand({ executable: process.execPath, baseArgs: [fileURLToPath(new URL('./quote-cli.mjs', import.meta.url))] })]]);
  const bindingText = await readFile(new URL('./bindings.sop', import.meta.url), 'utf8');
  const options = { catalog, bindingText, functions, commands };
  return { invoke: createBoundInvoker(options), inspection: inspectToolBindings(options) };
}
