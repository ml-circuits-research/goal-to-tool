import assert from 'node:assert/strict';
import test from 'node:test';
import {pools,statusFor} from './dataset.mjs';

test('masked postings skip exact-only candidates before the bounded generation cutoff',()=>{
    const exact='ember lattice';
    const term=(role,key)=>({role,key,tokens:key.split(' ')});
    const records=new Map(Array.from({length:130},(_,id)=>[id,{
        iri:'urn:opaque:'+id,types:new Set(),lexical:[term('alias',exact)],
    }]));
    records.set(131,{iri:'urn:opaque:131',types:new Set(['urn:kind:entity']),lexical:[
        term('alias',exact),term('description','ember arrangement'),
    ]});
    const exactHits=new Map([...records.keys()].map(id=>[id,id===131?null:exact]));
    const postings=new Map([['ember',exactHits],['lattice',new Map([...records.keys()].map(id=>[id,exact]))]]);
    const query={source:{term:exact,key:exact},phrase:exact,queryKey:exact,queryTokens:['ember','lattice'],
        form:'alias',requestedType:'urn:kind:entity'};
    const study={records,postings,shortToId:new Map([['first',0]]),
        store:{search:()=>({complete:true,candidates:[{id:'first'}]})}};
    const {full,masked,maskedComplete}=pools(study,query);
    assert.deepEqual(full,[0]);
    assert.deepEqual(masked.map(row=>row.id),[131]);
    assert.equal(maskedComplete,true);
    assert.equal(masked[0].status,'attested');
    assert.equal(statusFor(study,query,0),'unknown');
    records.get(0).types.add('urn:kind:time');
    assert.equal(statusFor(study,query,0),'datatype-conflict');
});
