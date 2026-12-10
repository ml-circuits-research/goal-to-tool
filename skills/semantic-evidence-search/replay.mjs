import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {rankSemanticEvidence} from './index.mjs';
const read = file => JSON.parse(readFileSync(file));
const [path, ...panels] = process.argv.slice(2);
if (!path || !panels.length) throw Error('Pass the readings/predictions directory and one or more baseline panel JSON paths.');
const {stories,questions} = read(path + '/readings.json');
const storyById = new Map(stories.map(story => [story.source.id, story]));
const predictions = new Map(read(path+'/predictions.json').map(row=>[row.key,row]));
const receipts = new Map();
for (const panel of panels) {
    for (const {id,turn,before} of read(panel).results) {
        if (before.receipt) receipts.set(id+'/'+turn, {...before.receipt, turn, verified: true});
    }
}
for (const question of questions) {
    const {source: originalSource, assertions} = storyById.get(question.id);
    const source = {...originalSource, id:'user-passage:sha256:'+createHash('sha256').update(originalSource.text).digest('hex')};
    const turn = Number(question.key.split('/').at(-1));
    const priorReceipts = [1,2,3].map(age=>receipts.get(question.id+'/'+(turn-age))).filter(Boolean);
    const ranked = rankSemanticEvidence({source,assertions,question:{text:question.text,sop:question.selected.semantic},turn,priorReceipts,limit:256});
    assert.equal(ranked.status,'ranked',question.key + ' ' + ranked.reason);
    const ids = new Map(assertions.map((row,index)=>[row.start,index]));
    const prediction = predictions.get(question.key);
    assert.equal(ranked.priorReceipt?.age ?? null,prediction.prior,question.key);
    const rank = f => [...ranked.candidates].sort((a,b)=>f(b)-f(a)||a.start-b.start).map(x=>ids.get(x.start));
    assert.deepEqual(rank(x=>x.components.lexical),prediction.ranks.lexical,question.key);
    assert.deepEqual(rank(x=>x.components.lexical + .35*x.components.semantic),prediction.ranks.semantic,question.key);
    assert.deepEqual(rank(x=>x.components.lexical + (ranked.priorReceipt ? .35*x.components.history/ranked.priorReceipt.age:0)),prediction.ranks.context,question.key);
    assert.deepEqual(ranked.candidates.map(x=>ids.get(x.start)),prediction.ranks.combined,question.key);
}
console.log(questions.length+' rows with exact receipt-age and four ranking-order matches');
