import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {gunzipSync} from 'node:zlib';
import {createPassageSearch} from '../passage-search/index.mjs';

const {values} = parseArgs({options:{pack:{type:'string'},index:{type:'string'},squad:{type:'string'},
    nq:{type:'string'},frozen:{type:'string'},python:{type:'string'},output:{type:'string'}}});
for (const option of ['pack','index','squad','nq','frozen','output'])
    if (!values[option]) throw Error('Supply --pack, --index, --squad, --nq, --frozen and --output');
const hash = value=>createHash('sha256').update(value).digest('hex');
const packed = await readFile(join(values.pack,'manifest.json.gz'));
const manifest = JSON.parse(gunzipSync(packed));
const packSha256 = '31bded16768a47c286becd292079122f5d7d4397a17b87d4250a00ccd581e6f0';
if (manifest.sourceSha256!==packSha256) throw Error('Unexpected source article corpus');
const titleKey = value=>value.normalize('NFKC').toLowerCase().replace(/_/gu,' ').trim().replace(/\s+/gu,' ');
const answerKey = value=>value.normalize('NFC').toLowerCase().replace(/[\p{P}]/gu,' ')
    .replace(/\b(a|an|the)\b/gu,' ').replace(/\s+/gu,' ').trim();
const textHas = (source,alias)=>Boolean(alias && (' '+source+' ').includes(' '+alias+' '));
const rows = new Map(), byTitle = new Map();
for (const shard of (await readdir(values.pack)).filter(name=>/^r\d{4}\.json\.gz$/u.test(name)).sort()) {
    const records = JSON.parse(gunzipSync(await readFile(join(values.pack,shard))));
    for (const [rawId,title,,text] of records) {
        const id = String(rawId), key = titleKey(title);
        if (rows.has(id)) throw Error('Repeated article ID');
        rows.set(id,{title,key,text});
        const ids = byTitle.get(key)??new Set();
        ids.add(id);
        byTitle.set(key,ids);
    }
}
if (rows.size!==manifest.articles) throw Error('Incomplete article catalog');
const fittedIds = (await readFile(join(values.index,'ids.txt'),'utf8')).trimEnd().split('\n');
if (fittedIds.length!==rows.size || fittedIds.some(id=>!rows.has(id)) ||
    new Set(fittedIds).size!==rows.size) throw Error('Fitted index does not cover this article corpus');
let order = 0;
for (const id of rows.keys()) if (fittedIds[order++]!==id) throw Error('Fitted article order does not match source shards');
const [nqBytes,squadBytes,frozenBytes] = await Promise.all([readFile(values.nq),readFile(values.squad),readFile(values.frozen)]);
const frozen = JSON.parse(frozenBytes);
const nqSha256 = 'f15567f38099f3615f5b8a685c0aef449c11ad90d3da3735e8d1b98115b40616';
const squadSha256 = '80a5225e94905956a6446d296ca1093975c4d3b3260f1d6c8f68bc2ab77182d8';
if (hash(nqBytes)!==nqSha256 || frozen.source.dev.sha256!==nqSha256 || hash(squadBytes)!==squadSha256)
    throw Error('Unexpected annotated source release');
const nqRows = nqBytes.toString('utf8').trimEnd().split(/\r?\n/u).map(line=>JSON.parse(line));
const indices = frozen.selections.diagnostic.indices;
if (nqRows.length!==3610 || indices.length!==128 || new Set(indices).size!==indices.length)
    throw Error('Unexpected NQ frozen cohort');
const nq = indices.map(id=>({id:String(id),question:nqRows[id].question,aliases:nqRows[id].answer}));
const squadArticles = JSON.parse(squadBytes).data;
const matched = squadArticles.filter(article=>byTitle.has(titleKey(article.title)));
const squad = matched.flatMap(article=>article.paragraphs.flatMap(paragraph=>paragraph.qas)
    .filter(item=>!item.is_impossible && item.answers.length)
    .sort((a,b)=>hash('latent-source-v1\n'+a.id).localeCompare(hash('latent-source-v1\n'+b.id)))
    .slice(0,4).map(item=>({id:item.id,question:item.question,aliases:item.answers.map(answer=>answer.text),
        title:titleKey(article.title)})));
if (!squad.length || new Set(squad.map(item=>item.id)).size!==squad.length) throw Error('No independent source-aligned cohort');
const cases = [...nq,...squad];
const elapsed = performance.now();
const projection = spawnSync(values.python??'python3',[fileURLToPath(new URL('./project.py',import.meta.url)),resolve(values.index)],{
    input:JSON.stringify(cases.map(item=>item.question)),encoding:'utf8',maxBuffer:16*1024*1024,
    env:{...process.env,OPENBLAS_NUM_THREADS:'3',OMP_NUM_THREADS:'3',MKL_NUM_THREADS:'3'},
});
if (projection.error || projection.status!==0) throw Error('Projection failed: '+(projection.error?.message??projection.stderr));
const latent = JSON.parse(projection.stdout);
if (latent.length!==cases.length || latent.some(list=>list.length>20 || new Set(list).size!==list.length || list.some(id=>!rows.has(id))))
    throw Error('Invalid latent rankings');
const latentSeconds = (performance.now()-elapsed)/1000;

function fuse(first,second) {
    const scores = new Map();
    for (const list of [first,second]) for (const [rank,id] of list.entries())
        scores.set(id,(scores.get(id)??0)+1/(21+rank));
    return [...scores].sort(([a,x],[b,y])=>y-x || a.localeCompare(b)).slice(0,20).map(([id])=>id);
}
const ranks = [1,5,10];
const keys = ['lexical10','lexical20','latent20','fusion20'];
const tally = Object.fromEntries(['nq','squad'].map(name=>[name,{empty:Object.fromEntries(keys.map(key=>[key,0])),
    article:Object.fromEntries(keys.map(key=>[key,[0,0,0]])),alias:Object.fromEntries(keys.map(key=>[key,[0,0,0]]))}]));
const lexical = createPassageSearch({loadShard:name=>readFile(join(values.pack,name)),cacheShards:64});
const termIndex = new Map();
const lookupRecord = row=>row.passages.map(passage=>String(passage.articleId));
const normalized = id=>{
    if (!termIndex.has(id)) termIndex.set(id,answerKey(rows.get(id).text));
    return termIndex.get(id);
};
const lexicalStarted = performance.now();
for (const [i,item] of cases.entries()) {
    const short = await lexical.search(item.question,{limit:10});
    const deep = await lexical.search(item.question,{limit:20});
    const lexical10 = lookupRecord(short), lexical20 = lookupRecord(deep), latent20 = latent[i];
    const choices = {lexical10,lexical20,latent20,fusion20:fuse(lexical20,latent20)};
    const group = tally[i<nq.length?'nq':'squad'];
    const aliases = item.aliases.map(answerKey);
    for (const key of keys) {
        const ids = choices[key];
        group.empty[key] += Number(!ids.length);
        const hit = ids.findIndex(id=>aliases.some(alias=>textHas(normalized(id),alias)))+1;
        const source = item.title ? ids.findIndex(id=>byTitle.get(item.title).has(id))+1 : 0;
        ranks.forEach((rank,index)=>{
            group.alias[key][index] += Number(hit>0 && hit<=rank);
            group.article[key][index] += Number(source>0 && source<=rank);
        });
    }
}
const titleCount = squad.filter(item=>textHas(answerKey(item.question),answerKey(item.title))).length;
const hashes = Object.fromEntries(await Promise.all(['articles.npy','ids.txt','projection.joblib'].map(async name=>
    [name,hash(await readFile(join(values.index,name)))])));
const admitted = key=>tally.nq.alias[key][2]>tally.nq.alias.lexical10[2] &&
    tally.squad.article[key][2]>tally.squad.article.lexical10[2] &&
    (tally.nq.alias.lexical10[0]-tally.nq.alias[key][0])/nq.length<=.02 &&
    (tally.squad.article.lexical10[0]-tally.squad.article[key][0])/squad.length<=.02;
const report = {packSha256,packManifestSha256:hash(packed),articles:rows.size,indexComponents:hashes,
    nqSha256,nqSelectionSha256:hash(indices.join('\n')),nqCases:nq.length,
    squadSha256,squadSampleSha256:hash(squad.map(item=>item.id).join('\n')),squadCases:squad.length,
    squadTitlesTotal:squadArticles.length,squadTitlesMatched:matched.length,squadQuestionsContainingTitle:titleCount,
    cutoffs:ranks,nq:{alias:tally.nq.alias,empty:tally.nq.empty},squad:tally.squad,
    passesDeploymentEvidenceGate:Object.fromEntries(['latent20','fusion20'].map(key=>[key,admitted(key)])),
    timing:{latentBatchSeconds:Number(latentSeconds.toFixed(2)),lexicalBothLimitsSeconds:Number(((performance.now()-lexicalStarted)/1000).toFixed(2))}};
const output = JSON.stringify(report,null,2)+'\n';
await writeFile(values.output,output);
process.stdout.write(output);
