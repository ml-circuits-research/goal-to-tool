import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rankAntecedents} from './index.mjs';

const model={weights:[1,...Array(14).fill(0)],bias:0};
const receipt={id:'old',alias:'Morgan Dale',question:'Who turned on the lights?',
    span:'Morgan Dale',verified:true,sourceId:'selected',turn:3};
const rank=(question,candidates)=>rankAntecedents({question,turn:7,sourceId:'selected',candidates,model});

test('only verified recent receipts from the identical source can be ranked',()=>{
    const ranked=rank('When did she leave?',[
        receipt,{...receipt,id:'near',turn:6},{...receipt,id:'stale',turn:0},
        {...receipt,id:'future',turn:7},{...receipt,id:'foreign',sourceId:'other'},
        {...receipt,id:'candidate',verified:false}]);
    assert.deepEqual(ranked.map(row=>row.id),['near','old']);
    assert.ok(ranked[0].score>ranked[1].score);
    assert.deepEqual(Object.keys(ranked[0]).sort(),['id','score']);
});
test('the scorer never invents antecedents or treats multi-reference requests as this experiment',()=>{
    for (const question of ['Who left?','She left.','When did he tell her?'])
        assert.deepEqual(rank(question,[receipt]),[]);
    assert.deepEqual(rank('When did she leave?',[]),[]);
});
