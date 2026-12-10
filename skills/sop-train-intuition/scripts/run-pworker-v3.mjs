import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, openSync } from 'node:fs';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const [workerEntry, pythonEntry, outputPath] = process.argv.slice(2);
if (!workerEntry || !pythonEntry || !outputPath)
    throw new Error('Usage: node run-pworker-v3.mjs /path/to/bin/pworker.mjs /path/to/python /new/output/directory');
const worker = await realpath(workerEntry);
// Keep the interpreter's virtual environment symlink intact.
const python = resolve(pythonEntry);
const output = resolve(outputPath);
const root = fileURLToPath(new URL('../../../', import.meta.url));
const task = fileURLToPath(new URL('../references/offline-v3.task.md', import.meta.url));
const corpus = join(output, 'problems-v3.sop');
const models = join(output, 'v3');
const workerHome = join(output, 'pworker');
const config = join(output, 'pworker-config.json');
const node = process.execPath;
const operation = (script, args, options) => ({
    argv: [node, join(root, 'scripts', script), ...args], cwd: root, timeoutMs: 120_000, ...options,
});

await mkdir(output, { mode: 0o700 });
const env = { PATH: process.env.PATH, PWORKER_HOME: workerHome, PWORKER_CONFIG: config };
await writeFile(config, JSON.stringify({
    providers: null,
    upstreams: null,
    defaultUpstream: null,
    fallback: null,
    tiers: null,
    gpuWindow: null,
    scheduler: null,
    neverStartModels: true,
    hostOps: {
        'intuition-v3-corpus': operation('intuition-corpus-v2.mjs', [corpus, 'v3']),
        'intuition-v3-train': operation('intuition-train.mjs', [corpus, models, 'v3', 'sop-relevance-features-v2'],
            { env: { INTUITION_PYTHON: python } }),
        'intuition-v3-evaluate': operation('intuition-benchmark-v2.mjs', [models, 'v3']),
    },
}, null, 2) + '\n');

const log = openSync(join(output, 'proxy.log'), 'w', 0o600);
const proxy = spawn(node, [worker, 'serve', '--host', '127.0.0.1', '--port', '0'], { env, stdio: ['ignore', log, log] });
closeSync(log);
const exited = once(proxy, 'exit');
const exec = promisify(execFile);
const invoke = (...args) => exec(node, [worker, ...args], { env, cwd: root, timeout: 400_000 });
try {
    const record = join(workerHome, 'server.json');
    let port;
    for (let attempt = 0; ; attempt++) {
        const started = await readFile(record, 'utf8').catch(error => {
            if (error.code !== 'ENOENT') throw error;
        });
        const status = started && JSON.parse(started);
        if (status?.pid === proxy.pid) {
            port = status.port;
            break;
        }
        if (proxy.exitCode !== null || attempt === 100) throw new Error('Local proxy startup failed. See ' + join(output, 'proxy.log'));
        await delay(50);
    }
    const healthResponse = await fetch('http://127.0.0.1:' + port + '/health', { signal: AbortSignal.timeout(5000) });
    const health = await healthResponse.json();
    if (!healthResponse.ok || !health.ok || Object.keys(health.upstreams ?? {}).length)
        throw new Error('Expected a loopback proxy with no configured providers');
    await writeFile(join(output, 'proxy-health.json'), JSON.stringify(health, null, 2) + '\n');
    const submitted = await invoke('job', 'submit', task, '--purpose', 'intuition-v3-offline', '--cwd', output,
        '--input', '{}', '--parallel', '1');
    const { id } = JSON.parse(submitted.stdout);
    if (!id) throw new Error('Ploinky Worker did not return a job ID');
    console.log('Submitted ' + id);
    const before = performance.now();
    const waiting = await invoke('job', 'wait', id, '--timeout', '390');
    const [results, status] = await Promise.all([invoke('job', 'results', id), invoke('job', 'show', id)]);
    const rows = JSON.parse(results.stdout);
    if (rows.length !== 1 || !rows[0].ok) throw new Error('Offline workflow failed: ' + JSON.stringify(rows));
    await writeFile(join(output, 'job-result.json'), results.stdout);
    await writeFile(join(output, 'job-status.json'), status.stdout);
    console.log(waiting.stdout.trim());
    console.log(JSON.stringify({ elapsedMs: Math.round(performance.now() - before), ...rows[0].value, output }));
} finally {
    if (proxy.exitCode === null) proxy.kill('SIGTERM');
    await exited;
}
