import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {generateCorpus} from './corpus.mjs';
import {loadGraphZip, rankGraphCandidates} from './model.mjs';

const path = process.argv[2];
if (!path) throw Error('Expected the deterministic model ZIP path');
const zip = await readFile(resolve(path));
const example = generateCorpus('validation')[0];
const input = {goal:example.goal,candidates:example.candidates,limit:12};
const node = rankGraphCandidates({...input,model:await loadGraphZip(zip)});
const expected = node.candidates.map(row=>row.candidate.id);
const folder = await mkdtemp(join(tmpdir(),'intuition-graph-chrome-'));
try {
  const source = `
    import {loadGraphZip, rankGraphCandidates} from './model.mjs';
    const bytes = Uint8Array.from(atob(${JSON.stringify(zip.toString('base64'))}), c=>c.charCodeAt(0));
    const model = await loadGraphZip(new Blob([bytes]));
    const result = rankGraphCandidates({... ${JSON.stringify(input)},model});
    document.body.textContent = JSON.stringify(result.candidates.map(row=>row.candidate.id));
  `;
  await build({
    stdin:{contents:source,resolveDir:fileURLToPath(new URL('./',import.meta.url))},
    outfile:join(folder,'check.mjs'),bundle:true,platform:'browser',format:'esm',target:'es2022',
  });
  const page = join(folder,'index.html');
  await writeFile(page,'<!doctype html><html><body>pending<script type="module" src="check.mjs"></script></body></html>\n');
  const output = execFileSync(process.env.CHROMIUM ?? 'chromium',[
    '--headless','--no-sandbox','--allow-file-access-from-files','--disable-gpu',
    '--disable-background-networking','--user-data-dir=' + join(folder,'profile'),
    '--virtual-time-budget=3000','--dump-dom',pathToFileURL(page).href,
  ],{encoding:'utf8',timeout:15000,stdio:['ignore','pipe','ignore']});
  if (!output.includes(JSON.stringify(expected))) throw Error('Chromium and Node ranked the smoke pool differently');
  process.stdout.write('Chromium and Node agree on all 12 ranked candidate IDs.\n');
} finally {
  await rm(folder,{recursive:true,force:true});
}
