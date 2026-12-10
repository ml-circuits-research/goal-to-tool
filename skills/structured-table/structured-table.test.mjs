import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {buildToolCatalog,cognitiveResult} from '../../tools/default/catalog.mjs';
import {createTableSource,groundTableQuery,structuredTableTools,
    tableInspectTool,tableFilterTool,tableReadTool,tableIntentRouting} from './index.mjs';
import {schemas} from './panel.mjs';

const definitions=structuredTableTools;
const compiled=installIntentRoles(buildToolCatalog(definitions),tableIntentRouting());
const makeSession=table=>createThinkingSession({definitions,compiled,context:{table}});
const q=JSON.stringify;

function fixture(spec,index) {
    const [title,record,identity,category,amount,date,flag,first,second,primary,secondary]=spec;
    const id='table-'+index;
    const columns=[
        {id:'entity',label:identity,type:'text'},
        {id:'category',label:category,type:'text'},
        {id:'amount',label:amount,type:'integer',terms:['measurement']},
        {id:'date',label:date,type:'date'},
        {id:'flag',label:flag,type:'boolean'}
    ];
    const low=12+index, middle=23+index, high=37+index;
    const rows=[
        {id:'a',cells:{entity:first,category:primary,amount:low,date:'2024-02-29',flag:true}},
        {id:'b',cells:{entity:second,category:secondary,amount:middle,date:'2024-09-08',flag:false}},
        {id:'c',cells:{entity:second,category:primary,amount:high,date:'2025-01-31',flag:true}}
    ];
    return {data:{id,title,record,identity:'entity',columns,rows},
        names:{category,amount,date,flag,first,second,primary,secondary},low,middle,high};
}

for(const [index,spec] of schemas.entries()) test(spec[0]+' has 20 typed query and isolation cases',async()=>{
    const f=fixture(spec,index), table=await createTableSource(f.data);
    const {category,amount,date,flag,first,second,primary,secondary}=f.names;
    const source=' source='+q(table.id);
    const root=(concept,args='',scope=source)=>'@g semantic-goal.query concept='+q(concept)+args+scope;
    const constraint=(key,args,id='f')=>'\n@'+id+' semantic-goal.constraint concept='+q(key)+args;
    const scan=(args,tail='')=>root(table.record,args)+tail;
    const cases=[
        ['lookup amount',root(amount,' possessor='+q(first)),[['a','amount',f.low]]],
        ['lookup with owner reference',root(amount,' possessor=$owner')+'\n@owner semantic-goal.query concept='+q(first),[['a','amount',f.low]]],
        ['lookup date',root(date,' possessor='+q(first)),[['a','date','2024-02-29']]],
        ['lookup boolean',root(flag,' possessor='+q(first)),[['a','flag',true]]],
        ['lookup title source',root(category,' possessor='+q(first),' source=$table')+
            '\n@table semantic-goal.query concept='+q(table.title.split(' ').at(-1))+
            ' property='+q(table.title.split(' ').slice(0,-1).join(' ')),[['a','category',primary]]],
        ['categorical projection',scan(' property='+q(amount)+' property=$f',constraint(category,' property='+q(primary))),[['a','amount',f.low],['c','amount',f.high]]],
        ['exact typed amount',scan(' property='+q(category)+' property=$f',constraint(amount,' quantity='+f.middle)),[['b','category',secondary]]],
        ['bounded integer range',scan(' property='+q(date)+' property=$f',constraint(amount,' minimum='+f.middle+' maximum='+f.high)),[['b','date','2024-09-08'],['c','date','2025-01-31']]],
        ['conjunction',scan(' property='+q(date)+' property=$f property=$z',constraint(amount,' minimum='+f.middle)+constraint(flag,' property="true"','z')),[['c','date','2025-01-31']]],
        ['schema column alias',root('measurement',' possessor='+q(first)),[['a','amount',f.low]]],
        ['count date filter',scan(' property=$f quantity=asked',constraint(date,' property="2024-09-08"')),1],
        ['count full table',scan(' quantity=asked'),3],
        ['count zero',scan(' property=$f quantity=asked',constraint(amount,' minimum=1000')),0],
        ['competing row values',root(amount,' possessor='+q(second)),'ambiguous-identity'],
        ['refined after clarification',root(amount,' property=$f possessor='+q(second))+constraint(category,' property='+q(secondary)),[['b','amount',f.middle]]],
        ['missing row',root(amount,' possessor="Absent"'),'not-found'],
        ['other source',root(amount,' possessor='+q(first),' source="another-table"'),null],
        ['wrong typed value',scan(' property=$f',constraint(date,' property="2024-02-31"')),null],
        ['write request','@g semantic-goal.task concept="delete" theme='+q(first)+source,null],
        ['unknown modifier',root(amount,' property="reserved" possessor='+q(first)),null]
    ];
    for(const [label,sop,expected] of cases){
        assert.equal(checkSemanticGoal(sop).ok,true,label);
        const plan=groundTableQuery(sop,{table});
        if(expected===null){
            assert.equal(plan,null,label);
            continue;
        }
        assert.ok(plan,label);
        const response=await makeSession(table).submitText(plan.requestText);
        assert.deepEqual(response.result.calls.map(call=>call.handler),
            [tableInspectTool,tableFilterTool,tableReadTool],label);
        const final=cognitiveResult(response.result,tableReadTool);
        if(expected==='not-found'){
            assert.equal(final.status,'not-found',label);
        }else if(typeof expected==='string'){
            assert.equal(final.status,'partial',label);
            assert.equal(final.value.reason,expected,label);
            assert.equal(final.evidence.length,0,label);
            assert.notEqual(final.value.narrowing.length,0,label);
        }else{
            assert.equal(response.status,'solved',response.cnlText);
            assert.equal(final.value.version,table.version);
            if(typeof expected==='number'){
                assert.equal(final.value.count,expected,label);
                const expectedIds=label==='count date filter'?['b']:label==='count full table'?['a','b','c']:[];
                assert.deepEqual(final.evidence[0].rowIds,expectedIds,label);
                assert.deepEqual(final.value.rowIds,expectedIds,label);
            }else{
                assert.deepEqual(final.evidence.map(w=>[w.rowId,w.columnId,w.value]),expected,label);
                assert.ok(final.evidence.every(w=>w.sourceId===table.id&&w.version===table.version),label);
            }
        }
        assert.ok(Object.isFrozen(table)&&Object.isFrozen(table.rows[0].cells));
    }
});

test('stale, tampered and unavailable selected tables cannot produce verified results',async()=>{
    const input=fixture(schemas[0],0).data;
    const table=await createTableSource(input);
    const sop='@g semantic-goal.query concept="Hardness" possessor="Calcite" source="table-0"';
    const plan=groundTableQuery(sop,{table});
    const modified=structuredClone(input);
    modified.rows[0].cells.amount+=1;
    const updated=await createTableSource(modified);
    const stale=await makeSession(updated).submitText(plan.requestText);
    assert.equal(stale.status,'tool_stopped');
    assert.equal(stale.result.calls.at(-1).handler,tableInspectTool);
    const authorized=await makeSession(table).submitText(plan.requestText);
    const receipt=cognitiveResult(authorized.result,tableReadTool);
    const verifier=definitions.find(tool=>tool.name===tableReadTool);
    const forged=verifier.run(receipt.input,{table,evidence:{eligible:{sourceId:table.id,version:table.version,title:table.title,rows:['b']}}});
    assert.equal(forged.status,'not-found');
    assert.equal(groundTableQuery(sop,{table:structuredClone(table)}),null);
    const switching=await makeSession((()=>{
        let calls=0;
        return ()=>++calls===1?table:updated;
    })()).submitText(plan.requestText);
    assert.equal(switching.status,'tool_stopped');
});

test('row bounds, invalid schemas, conflicting aliases and typed format are validated',async()=>{
    const input=fixture(schemas[1],1).data;
    for(const modify of [
        table=>{table.rows=[table.rows[0],table.rows[0]];},
        table=>{table.columns[1].terms=[table.columns[0].label];},
        table=>{table.rows[0].cells.amount=2.2;},
        table=>{table.rows[0].cells.date='2025-02-29';},
        table=>{table.rows[0].cells.flag='true';},
        table=>{delete table.rows[0].cells.entity;}
    ]){
        const invalid=structuredClone(input);
        modify(invalid);
        await assert.rejects(createTableSource(invalid),TypeError);
    }
    const oversized=structuredClone(input);
    oversized.rows=Array.from({length:257},(_,index)=>({...input.rows[0],id:'row-'+index}));
    await assert.rejects(createTableSource(oversized),TypeError);
    const many=structuredClone(oversized);
    many.rows.length=256;
    const table=await createTableSource(many);
    const list=groundTableQuery('@g semantic-goal.query concept="implement" source="table-1"',{table});
    const response=await makeSession(table).submitText(list.requestText);
    assert.equal(cognitiveResult(response.result,tableReadTool).value.reason,'projection-limit');
    const count=groundTableQuery('@g semantic-goal.query concept="implement" quantity=asked source="table-1"',{table});
    const counted=await makeSession(table).submitText(count.requestText);
    assert.equal(cognitiveResult(counted.result,tableReadTool).value.count,256);
});

test('one desired table answer can bind a different registered provider without re-grounding',async()=>{
    const table=await createTableSource(fixture(schemas[0],0).data);
    const plan=groundTableQuery('@g semantic-goal.query concept="Hardness" possessor="Calcite" source="table-0"',{table});
    const provider='table.alternate-read';
    const alternate=[...definitions.filter(tool=>tool.name!==tableReadTool),
        {...definitions.find(tool=>tool.name===tableReadTool),name:provider}];
    const compiled=installIntentRoles(buildToolCatalog(alternate),tableIntentRouting({provider}));
    const response=await createThinkingSession({definitions:alternate,compiled,context:{table}}).submitText(plan.requestText);
    assert.equal(response.status,'solved');
    assert.deepEqual(response.result.calls.map(call=>call.handler),[tableInspectTool,tableFilterTool,provider]);
    assert.equal(cognitiveResult(response.result,provider).evidence[0].rowId,'a');
    assert.throws(()=>installIntentRoles(buildToolCatalog(alternate),tableIntentRouting({provider:'some.untrusted-name'})));
});

test('trusted sole selection supports only a unique, unqualified cell lookup when the circuit has no source',async()=>{
    for(const [index,spec] of schemas.entries()){
        const {data,names}=fixture(spec,index);
        const table=await createTableSource(data);
        const opts={table,allowSelectedSource:true};
        const make=(raw,tableInContext=table,optIn=true)=>createThinkingSession({definitions,compiled,
            context:{table:tableInContext,allowSelectedSource:optIn}}).submitText(raw);
        const base=owner=>'@g semantic-goal.query concept='+q(names.amount)+' possessor='+q(owner);
        const sop=base(names.first);
        assert.equal(groundTableQuery(sop,{table}),null);
        const plan=groundTableQuery(sop,opts);
        assert.equal(plan.evidence.originalSemanticGoal,sop);
        assert.equal(plan.evidence.sourceAuthorization,'host-selection');
        const solved=await make(plan.requestText);
        assert.equal(solved.status,'solved');
        assert.equal(solved.observation.evidence[0].rowId,'a');
        assert.equal(solved.observation.evidence[0].sourceAuthorization,'host-selection');
        assert.equal(solved.observation.input.sop,sop);
        for(const invalid of [
            base(names.second),base('Absent'),sop+' source="foreign"',sop+' location="foreign"',
            sop+' source='+q(table.id)+' source="foreign"',sop+' time="yesterday"',
            sop.replace('semantic-goal.query','semantic-goal.task'),
            '@g semantic-goal.query concept='+q(data.record)+' quantity=asked',
            '@g semantic-goal.query concept="unknown" possessor='+q(names.first)
        ]) assert.equal(groundTableQuery(invalid,opts),null,invalid);
        const disabled=await make(plan.requestText,table,false);
        assert.equal(disabled.status,'tool_stopped');
        const switched=await createTableSource({...data,id:'switch-'+index});
        const changed=await make(plan.requestText,switched);
        assert.equal(changed.status,'tool_stopped');
        const fake=await make(plan.requestText,[table,switched]);
        assert.equal(fake.status,'tool_stopped');
        assert.equal(groundTableQuery(sop,{...opts,table:[table,switched]}),null);
    }
});

test('an exact proper-name source reference is interchangeable with a nominal modifier',async()=>{
    const table=await createTableSource({...fixture(schemas[3],3).data,title:'Studio table'});
    const prefix='@g semantic-goal.query concept="shelf" possessor="Fern" location=$s\n'+
        '@s semantic-goal.query concept="table" ';
    const plan=groundTableQuery(prefix+'name="Studio"',{table});
    assert.ok(plan);
    const response=await makeSession(table).submitText(plan.requestText);
    assert.equal(response.status,'solved');
    assert.equal(response.observation.evidence[0].rowId,'a');
    for(const suffix of ['name="Archive"','name="Studio" property="old"','name="Studio" name="Archive"'])
        assert.equal(groundTableQuery(prefix+suffix,{table,allowSelectedSource:true}),null);
});
