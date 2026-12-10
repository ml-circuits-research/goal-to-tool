import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {gzipSync,gunzipSync} from 'node:zlib';
import {buildTitleIndex} from './build-title-index.mjs';
import {createPassageSearch} from './index.mjs';
import {exactTitleKey,recordShard} from './title-index.mjs';

const json=bytes=>JSON.parse(gunzipSync(bytes));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

test('exact titles retain punctuation boundaries, qualifiers and all collision pointers',async t=>{
    const temp=await mkdtemp(join(tmpdir(),'title-fixture-'));
    t.after(()=>rm(temp,{recursive:true,force:true}));
    const corpus=join(temp,'corpus'), pack=join(temp,'pack');
    await mkdir(corpus);
    const titles=['A. B. Morris','A B Morris','Cora Bell (pilot)','Dr. Ober','José','Jose'];
    const shards={};
    for(const [index,title] of titles.entries()){
        const name=recordShard(index,1);
        const raw=gzipSync(JSON.stringify([[String(index),title,'https://example.test/'+index,'Text '+index]]));
        await writeFile(join(corpus,name),raw);
        shards[name]=raw.length;
    }
    const manifest={format:1,articles:titles.length,recordsPerShard:1,postingsShards:1,shards,
        source:'fixture',snapshot:'edition',sourceRevision:'revision',license:'fixture',licenseUrl:'https://example.test/license'};
    const loadShard=name=>readFile(join(corpus,name));
    const writeManifest=fields=>writeFile(join(corpus,'manifest.json.gz'),gzipSync(JSON.stringify({...manifest,...fields})));
    await writeManifest();
    await buildTitleIndex(corpus,pack);
    const visited=[];
    const loadTitleShard=name=>{visited.push(name);return readFile(join(pack,name));};
    const engine=createPassageSearch({loadShard,loadTitleShard});
    assert.equal(createPassageSearch({loadShard}).findTitle,undefined);
    assert.deepEqual(visited,[]);
    const collision=await engine.findTitle('a. b morris',{limit:1});
    assert.equal(collision.status,'ambiguous');
    assert.equal(collision.matches,2);
    assert.equal(collision.complete,false);
    assert.deepEqual((await engine.findTitle('A B Morris')).passages.map(page=>page.articleId),['0','1']);
    for(const name of ['Cora Bell','Cora Bell pilot','Ober','Dr Ober','José?'])
        assert.equal((await engine.findTitle(name)).status,'not-found');
    assert.equal((await engine.findTitle('Cora Bell (pilot)',{maxShards:1})).status,'budget');
    assert.equal((await engine.findTitle('Cora Bell (pilot)',{maxBytes:1})).status,'budget');
    assert.equal((await engine.findTitle('Jose')).passages[0].articleId,'5');
    assert.equal((await engine.findTitle('José')).passages[0].articleId,'4');
    const cleanRead=createPassageSearch({loadShard,loadTitleShard});
    await writeFile(join(corpus,recordShard(2,1)),Buffer.alloc(shards[recordShard(2,1)]));
    await assert.rejects(cleanRead.findTitle('Cora Bell (pilot)'),/Invalid exact title shard/);
    await writeManifest({sourceRevision:'other edition'});
    await assert.rejects(createPassageSearch({loadShard,loadTitleShard}).findTitle('Jose'),/does not match/);
});

test('whole published title pack conserves ordered source records and resolves independent samples',
    {skip:!process.env.SOP_PASSAGE_TITLE_INDEX_DIR},async ()=>{
        const corpus=fileURLToPath(new URL('assets/',import.meta.url));
        const pack=process.env.SOP_PASSAGE_TITLE_INDEX_DIR;
        const loadShard=name=>readFile(join(corpus,name));
        const loadTitleShard=name=>readFile(join(pack,name));
        const base=await loadShard('manifest.json.gz');
        const manifest=json(await loadTitleShard('titles-manifest.json.gz'));
        assert.equal(manifest.baseManifestSha256,sha(base));
        const {articles,recordsPerShard}=json(base);
        const keys=new Array(articles);
        let count=0, collisions=0;
        for(const [name,file] of Object.entries(manifest.shards)){
            const raw=await loadTitleShard(name);
            assert.equal(sha(raw),file.sha256);
            for(const [key,rows] of Object.entries(json(raw))){
                count++;
                collisions+=rows.length-1;
                for(const row of rows){
                    assert.ok(Number.isInteger(row)&&row>=0&&row<articles&&keys[row]===undefined);
                    keys[row]=key;
                }
            }
        }
        assert.equal(count,241723);
        assert.equal(collisions,64);
        const sampled=new Map();
        for(let index=0;sampled.size<192;index++){
            const row=createHash('sha256').update('title-pointer-review-v1/'+index).digest().readUInt32BE()%articles;
            sampled.set(row,undefined);
        }
        for(let row=0;row<articles;row+=recordsPerShard){
            const name=recordShard(row,recordsPerShard);
            const raw=await loadShard(name);
            assert.equal(sha(raw),manifest.records[name].sha256);
            for(const [offset,record] of json(raw).entries()){
                assert.equal(keys[row+offset],exactTitleKey(record[1]));
                if(sampled.has(row+offset))sampled.set(row+offset,record);
            }
        }
        const engine=createPassageSearch({loadShard,loadTitleShard});
        for(const [articleId,title,url,text] of sampled.values()){
            const outcome=await engine.findTitle(title);
            const actual=outcome.passages.find(page=>page.articleId===articleId);
            assert.equal(actual?.title,title);
            assert.equal(actual.url,url);
            assert.equal(actual.text,text);
            assert.equal(actual.sourceRevision,manifest.sourceRevision);
            assert.ok(outcome.shards<=5);
        }
    });
