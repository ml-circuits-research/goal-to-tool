import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { openSqliteFactStore } from '../knowledge/node.mjs';
import { runBundleSmoke } from '../tests/bundle-smoke.mjs';

const dist = new URL('../dist/', import.meta.url);
const read = name => readFile(new URL(name, dist));
const [runtime, tools, knowledge] = await Promise.all(['runtime.mjs', 'tools.mjs', 'knowledge.mjs']
    .map(name => import(new URL(name, dist))));
const directory = await mkdtemp(join(tmpdir(), 'gtt-smoke-'));
try {
    const result = await runBundleSmoke({ runtime, tools, knowledge, read,
        openStore: (catalog, name) => openSqliteFactStore({ path: join(directory, name + '.sqlite'), catalog }) });
    console.log('Node bundle smoke:', result);
} finally {
    await rm(directory, { recursive: true, force: true });
}

if (process.argv.includes('--node-only')) process.exit(0);
const html = `<!doctype html><meta charset="utf-8"><pre id="result">RUNNING</pre>
<script type="module">
import * as runtime from '/dist/runtime.mjs';
import * as tools from '/dist/tools.mjs';
import * as knowledge from '/dist/knowledge.mjs';
import { runBundleSmoke } from '/bundle-smoke.mjs';
const target = document.querySelector('#result');
try {
    const result = await runBundleSmoke({ runtime, tools, knowledge,
        read: async name => (await fetch('/dist/' + name)).arrayBuffer(),
        openStore: catalog => knowledge.openBrowserSqliteFactStore({ catalog }) });
    target.textContent = 'PASS ' + JSON.stringify(result);
} catch (error) {
    target.textContent = 'FAIL ' + error.stack;
}
</script>`;
const mime = { '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.zip': 'application/zip' };
const server = createServer(async (request, response) => {
    try {
        if (request.url === '/') {
            response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            return response.end(html);
        }
        const url = request.url === '/bundle-smoke.mjs' ? new URL('../tests/bundle-smoke.mjs', import.meta.url) :
            /^\/dist\/(?:chunks\/)?[a-zA-Z0-9_.-]+$/u.test(request.url ?? '') && new URL(request.url.slice(6), dist);
        if (!url || !mime[extname(url.pathname)]) return response.writeHead(404).end();
        const payload = await readFile(url);
        response.writeHead(200, { 'Content-Type': mime[extname(url.pathname)] });
        response.end(payload);
    } catch {
        response.writeHead(404).end();
    }
});
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
try {
    const run = promisify(execFile);
    const { stdout } = await run(process.env.BROWSER_BIN ?? 'chromium', [
        '--headless', '--no-sandbox', '--disable-gpu', '--disable-background-networking',
        '--virtual-time-budget=30000', '--dump-dom', 'http://127.0.0.1:' + server.address().port,
    ], { timeout: 60_000 });
    const result = stdout.match(/<pre id="result">(.*?)<\/pre>/su)?.[1];
    assert.ok(result?.startsWith('PASS'), result ?? 'No Chromium smoke result');
    console.log('Chromium bundle smoke:', result);
} finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
}
