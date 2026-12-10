import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {createPassageSearch} from '../../../nlu-demo/docs/build/agent/tools.mjs';
import {containsAlias} from '../../../nlu-demo/benchmarks/evidence/metrics.mjs';

const [parquet, python = 'python3'] = process.argv.slice(2);
if (!parquet) throw Error('Supply the pinned Simple English Wikipedia source parquet');
const demo = new URL('../../../nlu-demo/', import.meta.url);
const frozen = JSON.parse(await readFile(new URL('benchmarks/evidence/fixtures/frozen.json',demo)));
const assets = new URL('docs/build/agent/passage-search/',demo);
const manifest = JSON.parse(gunzipSync(await readFile(new URL('manifest.json.gz',assets))));
const response = await fetch(frozen.source.dev.url);
if (!response.ok) throw Error('Could not open the question corpus');
const data = Buffer.from(await response.arrayBuffer());
assert.equal(createHash('sha256').update(data).digest('hex'),frozen.source.dev.sha256);
const all = data.toString().trim().split('\n').map(line=>JSON.parse(line));
const search = createPassageSearch({loadShard:path=>readFile(new URL(path,assets)), cacheShards:256});
const cases = [], articles = new Set();
for (const index of frozen.selections.diagnostic.indices) {
    const {question,answer} = all[index];
    const found = await search.search(question,{limit:10});
    for (const p of found.passages) articles.add(String(p.articleId));
    cases.push({answer, passages:found.passages});
}
const extraction = spawnSync(python,[fileURLToPath(new URL('extract.py',import.meta.url)),parquet],{
    input:JSON.stringify({articles:[...articles], sha256:manifest.sourceSha256}),
    encoding:'utf8', maxBuffer:128*1024*1024
});
if (extraction.status !== 0) throw Error(extraction.stderr || extraction.error?.message);
const full = JSON.parse(extraction.stdout);
const stats=[];
for (const limit of [1,5,10]) {
    let leadHits=0,fullHits=0,gains=0,losses=0,leadBytes=0,fullBytes=0;
    for (const {answer,passages} of cases) {
        const chosen=passages.slice(0,limit);
        const texts=chosen.map(p=>full.articles[String(p.articleId)]);
        const lead = chosen.some(p=>containsAlias(p.text,answer));
        const complete = texts.some(t=>containsAlias(t,answer));
        leadHits+=lead;fullHits+=complete;gains+=complete&&!lead;losses+=lead&&!complete;
        leadBytes+=chosen.reduce((n,p)=>n+Buffer.byteLength(p.text),0);
        fullBytes+=texts.reduce((n,t)=>n+Buffer.byteLength(t),0);
    }
    stats.push({limit,leadHits,fullHits,gains,losses,meanLeadBytes:Math.round(leadBytes/cases.length),
        meanFullBytes:Math.round(fullBytes/cases.length)});
}
console.log(JSON.stringify({questions:cases.length,sourceRows:full.rows,sourceBytes:full.sourceBytes,
    distinctRetrievedArticles:articles.size,stats},null,2));
