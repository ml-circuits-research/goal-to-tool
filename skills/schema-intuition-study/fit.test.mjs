import assert from 'node:assert/strict';
import test from 'node:test';
import {listwiseGradient} from './fit.mjs';
import {parameterCount} from './ranker.mjs';

test('listwise target is mass across attested alternatives, not separate unknown labels',()=>{
    const {gradient,loss}=listwiseGradient([2,1,2],[true,false,true]);
    assert.ok(Math.abs(gradient.reduce((sum,value)=>sum+value,0))<1e-12);
    assert.ok(gradient[1]>0);
    assert.ok(gradient[0]<0&&gradient[0]===gradient[2]);
    assert.ok(loss>0);
    const shifted=listwiseGradient([10002,10001,10002],[true,false,true]);
    assert.ok(Math.abs(loss-shifted.loss)<1e-11);
    assert.throws(()=>listwiseGradient([1,2],[false,false]),/attested/);
    assert.equal(parameterCount(0),12);
    assert.equal(parameterCount(32),417);
});
