import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { loadCatalog } from '../lib/contracts.mjs';
import { runAgent } from '../lib/engine.mjs';
import { registerMaintenanceTools } from '../examples/tool-bindings/register.mjs';

export async function runToolBindingsDemo(outputDirectory = resolve('runs/tool-bindings')) {
  const base = new URL('../examples/tool-bindings/', import.meta.url);
  const [catalogText, requestText, domainContextText] = await Promise.all(['catalog.sop', 'request.sop', 'context.sop'].map(name => readFile(new URL(name, base), 'utf8')));
  const catalog = loadCatalog(catalogText), registered = await registerMaintenanceTools(catalog);
  const result = await runAgent({ catalogText, requestText, domainContextText, invoke: registered.invoke, executionId: 'ordinary-tools-quote' });
  await mkdir(outputDirectory, { recursive: true });
  await Promise.all([
    writeFile(resolve(outputDirectory, 'bindings.sop'), registered.inspection.text),
    writeFile(resolve(outputDirectory, 'report.sop'), result.reportText),
    writeFile(resolve(outputDirectory, 'progress.sop'), result.progressText),
    writeFile(resolve(outputDirectory, 'trace.sop'), result.traceText),
    ...result.plans.map((plan, i) => writeFile(resolve(outputDirectory, `plan-${i + 1}.sop`), plan.text)),
    ...result.observations.map((observation, i) => writeFile(resolve(outputDirectory, `observation-${i + 1}.sop`), observation.text)),
  ]);
  return { result, inspection: registered.inspection, outputDirectory };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { result } = await runToolBindingsDemo(process.argv[2] ? resolve(process.argv[2]) : undefined);
  process.stdout.write(result.reportText);
  if (result.status !== 'solved') process.exitCode = 1;
}
