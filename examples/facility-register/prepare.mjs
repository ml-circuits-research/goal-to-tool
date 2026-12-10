import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadCatalog} from '../../lib/contracts.mjs';
import {parseCsv, parseKnowledgePackage, convertKnowledgeDataset, prepareKnowledgePackage, knowledgeReport} from '../../knowledge/knowledge-package.mjs';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';

export const packageRoot = fileURLToPath(new URL('./', import.meta.url));
const inputs = [
  {source: 'equipment.csv', target: 'data/equipment.sop', mapping: 'equipment_mapping'},
  {source: 'procedures.csv', target: 'data/procedures.sop', mapping: 'procedure_mapping', moneyColumn: 'HourlyEUR'},
  {source: 'budgets.csv', target: 'data/budgets.sop', mapping: 'budget_mapping', moneyColumn: 'LimitEUR'},
];
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');

/** Nonnegative decimal euros, zero to two fractional digits; no floating-point multiplication. */
export function eurosToCents(value) {
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value))
    throw new TypeError('Euro amount must be an unsigned decimal with at most two fractional digits');
  const [euros, fraction = ''] = value.split('.');
  const cents = BigInt(euros) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Euro amount exceeds safe integer cents');
  return Number(cents);
}

// Re-encode through the project's CSV parser/converter; source text is never executed.
const csvText = ({header, rows}) => [header, ...rows]
  .map(row => row.map(value => '"' + value.replaceAll('"', '""') + '"').join(',')).join('\n') + '\n';

export function normalizeFacilitySource({manifestText, catalogText, sourceTexts}) {
  const catalog = loadCatalog(catalogText);
  const manifest = parseKnowledgePackage(manifestText, {catalog});
  const datasets = new Map(), notices = [];
  let remainingFacts = manifest.limits.maxFacts;
  for (const input of inputs) {
    const original = sourceTexts.get(input.source);
    if (typeof original !== 'string') throw new TypeError('Missing source snapshot ' + input.source);
    const dataset = manifest.datasets.find(item => item.path === input.target);
    const mapping = manifest.mappings.get(input.mapping);
    if (!dataset || !mapping) throw new TypeError('Missing declared dataset or mapping for ' + input.source);
    const table = parseCsv(original, {maxRows: remainingFacts, maxColumns: manifest.limits.maxColumns});
    if (input.moneyColumn) {
      const offset = table.header.indexOf(input.moneyColumn);
      if (offset < 0) throw new TypeError('Missing money column ' + input.moneyColumn);
      for (const row of table.rows) row[offset] = String(eurosToCents(row[offset]));
    }
    const entries = convertKnowledgeDataset({...dataset, path: 'source/' + input.source,
      format: 'csv', mapping, delimiter: ','}, csvText(table), {catalog, remainingFacts});
    remainingFacts -= entries.length;
    const data = serializeNativeFacts(entries.map(entry => entry.fact), {catalog, metadata: entries});
    datasets.set(input.target, data);
    notices.push({code: 'source_sha256', message: 'source/' + input.source + ' sha256=' + sha256(original)});
    notices.push({code: 'canonical_sha256', message: input.target + ' sha256=' + sha256(data)});
  }
  const prepared = prepareKnowledgePackage({manifestText, catalogText, datasets});
  return {datasets, prepared, reportText: knowledgeReport('prepare', {...prepared, notices}, {
    detail: 'Project CSV parser and declared mappings used. HourlyEUR and LimitEUR converted exactly from euros to integer cents. Only asserted facts emitted.',
  })};
}

export async function prepareFacilityPackage(root = packageRoot) {
  const manifestText = await readFile(join(root, 'manifest.sop'), 'utf8');
  const catalogText = await readFile(join(root, 'catalog.sop'), 'utf8');
  const sourceTexts = new Map(await Promise.all(inputs.map(async input =>
    [input.source, await readFile(join(root, 'source', input.source), 'utf8')])));
  const result = normalizeFacilitySource({manifestText, catalogText, sourceTexts});
  await mkdir(join(root, 'data'), {recursive: true});
  for (const [path, text] of result.datasets) await writeFile(join(root, path), text);
  await writeFile(join(root, 'preparation.sop'), result.reportText);
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.stdout.write((await prepareFacilityPackage()).reportText);
