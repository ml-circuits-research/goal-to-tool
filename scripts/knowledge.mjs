/** knowledge <validate|preview|import|check> manifest.sop [--db path] [--clock-ms epoch] [--snapshot token --digest sha256] */
import { loadKnowledgePackage, previewKnowledgePackage, importKnowledgePackage, checkKnowledgePackage } from '../knowledge/knowledge-node.mjs';
import { knowledgeReport } from '../knowledge/knowledge-package.mjs';

let prepared;
const [command, manifestPath, ...args] = process.argv.slice(2);
try {
    if (!['validate', 'preview', 'import', 'check'].includes(command) || !manifestPath || args.length % 2) throw new TypeError('Usage: knowledge <validate|preview|import|check> manifest.sop [--db path] [--clock-ms epoch] [--snapshot token --digest sha256]');
    const options = new Map();
    for (let index = 0; index < args.length; index += 2) {
        const key = args[index], value = args[index + 1];
        if (!['--db', '--snapshot', '--digest', '--clock-ms'].includes(key) || options.has(key) || !value) throw new TypeError('Invalid or duplicate CLI option ' + key);
        options.set(key, value);
    }
    if (command !== 'import' && (options.has('--snapshot') || options.has('--digest'))) throw new TypeError('Snapshot/digest are accepted only for import');
    if (command === 'validate' && options.has('--db')) throw new TypeError('Validate has no database effects and takes no --db');
    if (command !== 'validate' && !options.has('--db')) throw new TypeError('--db is required');
    if (command === 'import' && (!options.has('--snapshot') || !options.has('--digest'))) throw new TypeError('Import requires reviewed --snapshot and --digest');
    prepared = await loadKnowledgePackage(manifestPath);
    const clockMs = options.get('--clock-ms');
    if (clockMs !== undefined && (!/^\d+$/.test(clockMs) || !Number.isSafeInteger(Number(clockMs)))) throw new TypeError('Invalid --clock-ms');
    const host = { clock: clockMs === undefined ? undefined : () => Number(clockMs), dbPath: options.get('--db'), expectedSnapshot: options.get('--snapshot'), expectedDigest: options.get('--digest') };
    const result = command === 'preview' ? await previewKnowledgePackage(prepared, host)
        : command === 'import' ? await importKnowledgePackage(prepared, host)
        : command === 'check' ? await checkKnowledgePackage(prepared, host)
        : { ok: true, digest: prepared.digest, detail: 'Syntax, canonical types, mappings and assertion provenance validated; execution usefulness requires the package checks and domain acceptance tests.' };
    process.stdout.write(knowledgeReport(command, prepared, result));
    if (result.ok === false) process.exitCode = 2;
} catch (error) {
    process.stdout.write(knowledgeReport(command ?? 'unknown', prepared, { ...error.report, ...(prepared?.digest ? { digest: prepared.digest } : {}), status: 'rejected', error: error.code ?? 'invalid_package', detail: error.message }));
    process.exitCode = 1;
}
