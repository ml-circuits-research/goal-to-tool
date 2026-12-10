import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const [baselinePath,candidatePath]=process.argv.slice(2);
if(!baselinePath||!candidatePath)throw Error('Pass the baseline and opt-in result JSON files.');
const [baseline,candidate]=[baselinePath,candidatePath].map(path=>JSON.parse(readFileSync(path,'utf8')));
assert.equal(baseline.runtime.fixtureSha256,candidate.runtime.fixtureSha256);
assert.equal(candidate.runtime.presentEvidence,true);
assert.equal(baseline.runtime.presentEvidence,candidate.runtime.printFailures===true);
assert.notEqual(baseline.runtime.printFailures,true);
assert.equal(baseline.rows.length,candidate.rows.length);
const same=['id','family','status','witness','world','facts','calls','effects','success','valueOK','stateOK'];
for(const [index,before] of baseline.rows.entries()){
    const after=candidate.rows[index];
    for(const field of same)assert.deepEqual(after[field],before[field],before.id+' '+field);
}
console.log(JSON.stringify({baseline:baseline.summary,candidate:candidate.summary,invariantRows:candidate.rows.length},null,2));
