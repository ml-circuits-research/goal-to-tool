import assert from 'node:assert/strict';
import test from 'node:test';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {compileSemanticMatcher} from './index.mjs';

const policy=`
@trial semantic-match.pattern root=$request
@request semantic-match.node wire_kind="semantic-goal.query"
@head semantic-match.role node=$request key="concept" order="sequence" item=$intent
@branches semantic-match.role node=$request key="property" order="bag" item=$left item=$right
@intent semantic-match.term kind="string" capture="intent"
@left semantic-match.term kind="ref" target=$upper_node
@right semantic-match.term kind="ref" target=$lower_node
@upper_node semantic-match.node wire_kind="semantic-goal.query"
@lower_node semantic-match.node wire_kind="semantic-goal.query"
@upper semantic-match.role node=$upper_node key="concept" order="sequence" item=$over
@lower semantic-match.role node=$lower_node key="concept" order="sequence" item=$under
@upper_time semantic-match.role node=$upper_node key="condition" order="sequence" item=$shared
@lower_time semantic-match.role node=$lower_node key="condition" order="sequence" item=$shared
@over semantic-match.term kind="string" literal="above"
@under semantic-match.term kind="string" literal="below"
@shared semantic-match.term kind="ref" target=$scope
@scope semantic-match.node wire_kind="semantic-goal.query"
@start semantic-match.role node=$scope key="minimum" order="sequence" item=$year
@end semantic-match.role node=$scope key="maximum" order="sequence" item=$year
@year semantic-match.term kind="integer" capture="year"
`;
const matcher=compileSemanticMatcher(policy);
const ref=id=>({$ref:id});
const q=(id,slots)=>({id:ref(id),type:'semantic-goal.query',...slots});

test('checked circuit matcher preserves shared identity, typed conditions and total consumption across generated graphs',t=>{
    const count={positive:0,negative:0};
    for(let index=0;index<40;index++){
        const ids=['root','scope','lower','upper','split','unused'].map(label=>label+'_'+index);
        const [root,scope,lower,upper,split,unused]=ids;
        const concept=['transfer','treat','record','place','reserve'][index%5];
        const year=1750+index;
        const circuit=({reverse=false,shared=true,missing=false,conflict=false,negated=false,extra=false})=>{
            const top=q(root,{concept,property:(reverse?[lower,upper]:[upper,lower]).map(ref),...(extra&&{purpose:ref(unused)}),...(negated&&{polarity:'negative'})});
            const up=q(upper,{concept:'above',condition:ref(scope)});
            const down=q(lower,{concept:'below',...(missing?{}:{condition:ref(shared?scope:split)})});
            const common=q(scope,{minimum:year,maximum:year+Number(conflict)});
            const aliases=shared?[]:[q(split,{minimum:year,maximum:year})];
            const children=reverse?[down,common,up]:[up,down,common];
            return emitSemantic([top,...children,...aliases,...(extra?[q(unused,{concept:'somewhere'})]:[])]);
        };
        for(const reverse of [false,true]){
            const checked=checkSemanticGoal(circuit({reverse}));
            assert.equal(checked.ok,true);
            const found=matcher.match(checked);
            assert.equal(found.status,'matched');
            assert.deepEqual(found.captures.year,{kind:'integer',value:year});
            assert.deepEqual(found.captures.intent,{kind:'string',value:concept});
            assert.equal(found.witness.find(row=>row.node==='scope').wire,scope);
            assert.equal(found.witness.flatMap(row=>row.slots).length,checked.wires.flatMap(row=>row.slots).length);
            count.positive++;
        }
        for(const config of [{conflict:true},{shared:false},{missing:true},{negated:true},{extra:true},
            {shared:false,reverse:true},{negated:true,reverse:true}]){
            const checked=checkSemanticGoal(circuit(config));
            assert.equal(checked.ok,true,JSON.stringify(checked.findings));
            assert.equal(matcher.match(checked).status,'unmatched');
            count.negative++;
        }
    }
    t.diagnostic(JSON.stringify(count));
});

test('typed atoms differ from quoted words and the matcher exposes bounded failure',()=>{
    const atomPolicy=`
@p semantic-match.pattern root=$r
@r semantic-match.node wire_kind="semantic-goal.query"
@role semantic-match.role node=$r key="agent" order="sequence" item=$a
@a semantic-match.term kind="atom" literal=asked
`;
    const phrases=compileSemanticMatcher(atomPolicy);
    assert.equal(phrases.match(checkSemanticGoal('@g semantic-goal.query agent=asked')).status,'matched');
    assert.equal(phrases.match(checkSemanticGoal('@g semantic-goal.query agent="asked"')).status,'unmatched');
    const large=['@g semantic-goal.query'+Array.from({length:64},(_,index)=>' property=$extra'+index).join('')+' agent=asked',...Array.from({length:64},(_,index)=>
        '@extra'+index+' semantic-goal.query name="Name"')].join('\n');
    assert.equal(phrases.match(checkSemanticGoal(large)).status,'budget');
    const heavy=compileSemanticMatcher(`
@p semantic-match.pattern root=$r
@r semantic-match.node wire_kind="semantic-goal.query"
@role semantic-match.role node=$r key="property" order="bag"${' item=$literal'.repeat(8)}
@literal semantic-match.term kind="string" literal="same"
`);
    assert.equal(heavy.match(checkSemanticGoal('@g semantic-goal.query'+' property="same"'.repeat(8))).status,'budget');
});

test('ambiguous bag captures are reported instead of choosing an order',()=>{
    const bag=compileSemanticMatcher(`
@p semantic-match.pattern root=$r
@r semantic-match.node wire_kind="semantic-goal.query"
@role semantic-match.role node=$r key="either" order="bag" item=$a item=$b
@a semantic-match.term kind="string" capture="first"
@b semantic-match.term kind="string" capture="second"
`);
    assert.equal(bag.match(checkSemanticGoal('@g semantic-goal.query either="Ruby" either="Azure"')).status,'ambiguous');
    const sequence=compileSemanticMatcher(`
@p semantic-match.pattern root=$r
@r semantic-match.node wire_kind="semantic-goal.query"
@role semantic-match.role node=$r key="name" order="sequence" capture="parts" kind="string" minimum=1 maximum=3
`);
    assert.deepEqual(sequence.match(checkSemanticGoal('@g semantic-goal.query name="Lee" name="Arthur"')).captures.parts.value,['Lee','Arthur']);
    assert.throws(()=>compileSemanticMatcher(policy.replace('minimum','unknown_role')),/Invalid/u);
});
