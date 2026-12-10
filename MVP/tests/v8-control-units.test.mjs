import test from 'node:test';
import assert from 'node:assert/strict';
import {compileControls,durationUnits} from '../src/controls.mjs';
const request=unit=>'@task semantic-goal.task concept="finish" agent=assistant given=$time\n@time semantic-goal.preference concept="execution" property="time-budget" quantity=2 unit="'+unit+'"\n';
test('declared duration spellings preserve exact budgets and normalize to milliseconds',()=>{
 for(const [unit,factor]of Object.entries(durationUnits)){
  const text=request(unit),controls=compileControls(text);assert.equal(controls.get('execution.time-budget'),2*factor);
  assert.match(controls.text,/unit="millisecond"/);assert.equal(compileControls('@task semantic-goal.task concept="finish" agent=assistant\n',controls.text).get('execution.time-budget'),2*factor);
 }
 for(const unit of ['m','month','forever','constructor'])assert.throws(()=>compileControls(request(unit)),/Invalid duration for execution.time-budget/);
});
