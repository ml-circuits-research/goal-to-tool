import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';

// A new request can carry an earlier user profile as a "given". Discharge
// only an identical statement actually retained in this session. Keep all
// restrictions and any shared nodes reachable through other semantic roles.
export function createGivenIndex(){
  const known=new Map();
  const background=new Set(['semantic-goal.profile','semantic-goal.info']);
  function circuit(text){
    const parsed=checkSemanticGoal(text);
    if(!parsed.ok || parsed.wires.length>32)return null;
    const byId=new Map(parsed.wires.map(w=>[w.id,w]));
    function signature(root){
      const active=new Set(),cache=new Map();
      function visit(wire){
        if(!wire || active.has(wire.id))throw Error('Cyclic semantic premise');
        if(cache.has(wire.id))return cache.get(wire.id);
        active.add(wire.id);
        const slots=wire.slots.map(slot=>[slot.key,slot.kind,slot.kind==='ref'?visit(byId.get(slot.raw.slice(1))):slot.raw]);
        active.delete(wire.id);
        const key=JSON.stringify([wire.type,slots]);
        if(key.length>16384)throw Error('Semantic premise is too large');
        cache.set(wire.id,key);
        return key;
      }
      try{return visit(root)}catch{return null}
    }
    return {wires:parsed.wires,byId,signature};
  }
  function record(sop,id){
    const c=circuit(sop);
    if(!c || !background.has(c.wires[0].type))return;
    const key=c.signature(c.wires[0]);
    if(key)known.set(key,id);
  }
  function resolve(sop){
    const c=circuit(sop),used=[],remove=new Set();
    if(!c)return null;
    const root=c.wires[0];
    for(const slot of root.slots){
      if(slot.key!=='given' || slot.kind!=='ref')continue;
      const premise=c.byId.get(slot.raw.slice(1));
      if(!premise || !background.has(premise.type))continue;
      const source=known.get(c.signature(premise));
      if(source){remove.add(slot);used.push({wire:premise.id,statement:source});}
    }
    if(!used.length)return null;
    const reachable=new Set();
    function mark(w){
      if(reachable.has(w.id))return;
      reachable.add(w.id);
      for(const slot of w.slots)if(!remove.has(slot)&&slot.kind==='ref')mark(c.byId.get(slot.raw.slice(1)));
    }
    mark(root);
    const request=c.wires.filter(w=>reachable.has(w.id)).map(w=>['@'+w.id,w.type,...w.slots.filter(s=>!remove.has(s)).map(s=>s.key+'='+s.raw)].join(' ')).join('\n');
    return checkSemanticGoal(request).ok?{request,used}:null;
  }
  return {record,resolve};
}
