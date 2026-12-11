import {loadCatalog} from '../../lib/contracts.mjs';
import {semanticGoalSchema} from '../../lib/semantic-goal.mjs';
import {serializeCircuit} from '../../lib/sop.mjs';
import {stableKey} from '../../lib/terms.mjs';
import {readFragmentArchive} from './fragment-reader.mjs';
import {expected,lesson,protocol} from './cases.mjs';
import {execute,nativeCompiler,readOriginal} from './native.mjs';
import {inputConcept,install,internal,openConcept,ref,setType,worldFor} from './world.mjs';

const kindType={string:'string',integer:'integer',ref:setType};
const byRole=wire=>Object.fromEntries(wire.slots.map(slot=>[slot.key,slot]));
const op=(effect,args)=>({effect,args});

// Derive the grammar from the installed effect and prerequisite port bindings.
export function grammar(catalogText){
    const catalog=loadCatalog(catalogText);
    const entries=new Map();
    for(const tool of catalog.tools){
        for(const provided of tool.provides){
            if(!provided.concept.startsWith('lf-'))continue;
            const {slots}=catalog.facts.get(provided.concept);
            if(!slots.value)continue;
            const inputs={};
            for(const port of tool.params){
                const key=port.name;
                if(['source','revision','job'].includes(key))continue;
                const supported=internal(key)
                    ? tool.needs.some(need=>need.concept===inputConcept(key,port.datatype)&&need.value?.$var===port.variable)
                    : provided[key]?.$var===port.variable;
                if(!supported)throw Error('No checked role binding for '+key);
                inputs[key]=port.datatype;
            }
            const entry={effect:provided.concept,inputs,output:slots.value.datatype,cost:tool.cost};
            if(entries.has(entry.effect)&&stableKey(entries.get(entry.effect))!==stableKey(entry))
                throw Error('Incompatible contracts share an experimental effect');
            entries.set(entry.effect,entry);
        }
    }
    return [...entries.values()].sort((a,b)=>a.effect.localeCompare(b.effect));
}

function pattern(wire){
    return {type:wire.type,slots:wire.slots.map(slot=>({
        role:slot.key,kind:slot.kind,...(['concept','quantity','identity'].includes(slot.key)&&{literal:slot.value})
    }))};
}
function slotShapeMatches(a,b){
    return stableKey(a)===stableKey(b);
}
function scopes(graph){
    return graph.wires.get(graph.root);
}

/** Enumerate finite typed expressions in increasing declared cost. */
export function enumerate(entries,wire,output,{maxCost,maxCandidates}){
    const buckets=Array.from({length:maxCost+1},()=>new Map());
    const add=(cost,type,expr)=>{
        let list=buckets[cost].get(type);
        if(!list)buckets[cost].set(type,list=[]);
        if(list.length<maxCandidates)list.push(expr);
    };
    const captures=byRole(wire);
    if(Object.values(captures).some(slot=>slot.kind==='ref'))
        for(const slot of wire.slots.filter(row=>row.kind==='ref'))
            add(0,setType,{role:slot.key});
    for(let cost=1;cost<=maxCost;cost++){
        for(const entry of entries){
            if(entry.cost>cost)continue;
            const ports=Object.entries(entry.inputs);
            function bind(index,remaining,args){
                if(!remaining&&index===ports.length){
                    add(cost,entry.output,op(entry.effect,args));
                    return;
                }
                if(index===ports.length)return;
                const [key,type]=ports[index];
                if(!internal(key)){
                    if(kindType[captures[key]?.kind]===type)bind(index+1,remaining,{...args,[key]:{role:key}});
                    return;
                }
                for(let childCost=0;childCost<=remaining;childCost++){
                    for(const choice of buckets[childCost].get(type)??[]){
                        if(key==='right'&&stableKey(args.left)===stableKey(choice))continue;
                        bind(index+1,remaining-childCost,{...args,[key]:choice});
                    }
                }
            }
            bind(0,cost-entry.cost,{});
        }
    }
    return buckets.flatMap(bucket=>bucket.get(output)??[]).slice(0,maxCandidates);
}

// The shared source-independent lexically explicit projection. No verb aliasing.
export function rawRelational(wire,native){
    const values=byRole(wire);
    if(wire.type!=='semantic-goal.query'||wire.slots.length!==3||
        values.concept?.value!=='members'||values.agent?.kind!=='string'||values.topic?.kind!=='string')return null;
    return native.operation('lf-relation',{agent:values.agent.value,topic:values.topic.value});
}
function fromExpression(expression,wire,native,resolve){
    const slots=byRole(wire);
    function visit(expr){
        if(expr.role){
            const slot=slots[expr.role];
            return slot.kind==='ref'?resolve(slot.value.$ref):slot.value;
        }
        const args={};
        for(const [port,term] of Object.entries(expr.args)){
            const value=visit(term);
            if(value===null)return null;
            args[port]=value;
        }
        return native.operation(expr.effect,args);
    }
    return visit(expression);
}
function consumes(expression){
    if(expression.role)return new Set([expression.role]);
    return new Set(Object.values(expression.args).flatMap(term=>[...consumes(term)]));
}
function operations(expression){
    if(expression.role)return 0;
    return 1+Object.values(expression.args).reduce((sum,child)=>sum+operations(child),0);
}
const outputType=kind=>kind==='set'?setType:'integer';
export async function train(){
    const base=worldFor(protocol.fitSeeds[0],0);
    const entries=grammar(install(base).fixed);
    const arity={minimum:2,maximum:protocol.maxProgramOperations};
    const templates=[],statistics=[];
    for(const kind of ['set','count']){
        const shape=pattern(scopes(readOriginal(lesson(base,kind))));
        const candidates=enumerate(entries,scopes(readOriginal(lesson(base,kind))),outputType(kind),
            {maxCost:protocol.maxProgramOperations,maxCandidates:protocol.maxOfflineCandidates});
        const survivors=[];
        let executions=0;
        for(const expression of candidates){
            let passed=0;
            for(const seed of protocol.fitSeeds){
                for(const variant of protocol.fitVariants){
                    const world=worldFor(seed,variant);
                    const graph=readOriginal(lesson(world,kind)),native=nativeCompiler(world,entries);
                    const root=fromExpression(expression,scopes(graph),native,id=>rawRelational(graph.wires.get(id),native));
                    if(root===null)break;
                    const outcome=await execute(install(world),native.runRequest(root),protocol.limits);
                    executions++;
                    if(outcome.status!=='solved'||stableKey(outcome.value)!==stableKey(expected(world,kind)))break;
                    passed++;
                }
                if(passed%protocol.fitVariants.length||passed===0)break;
                if(passed!==(protocol.fitSeeds.indexOf(seed)+1)*protocol.fitVariants.length)break;
            }
            const used=consumes(expression);
            if(passed===protocol.fitSeeds.length*protocol.fitVariants.length&&operations(expression)>=arity.minimum&&
                operations(expression)<=arity.maximum&&shape.slots.every(slot=>slot.literal!==undefined||used.has(slot.role))){
                templates.push({shape,expression,output:outputType(kind),checks:passed});
                survivors.push(expression);
            }
        }
        statistics.push({kind,candidates:candidates.length,executions,survivors:survivors.length});
    }
    return {templates,statistics};
}

export function writeLibrary(templates){
    const rows=[];
    let serial=0;
    const add=(type,fields)=>{
        const id=ref('frag'+ ++serial);
        rows.push({id,type,...fields});return id;
    };
    for(const {shape,expression,output,checks} of templates){
        const owner=add('fragment.pattern',{wireType:shape.type,output,checks});
        for(const slot of shape.slots)add('fragment.slot',{owner,...slot});
        function step(expr){
            const id=add('fragment.step',{owner,effect:expr.effect});
            for(const [name,child] of Object.entries(expr.args))
                add('fragment.port',{owner,step:id,name,...(child.role?{capture:child.role}:{from:step(child)})});
            return id;
        }
        rows.find(row=>row.id===owner).entry=step(expression);
    }
    return serializeCircuit(rows);
}
export function readLibrary(source,entries){
    const declarations=new Map(entries.map(entry=>[entry.effect,entry]));
    return readFragmentArchive(source,{maxOperations:protocol.maxProgramOperations}).map(({id,...template})=>{
        const {shape,expression,output}=template;
        for(const {role,kind,literal} of shape.slots){
            const structural=['concept','quantity','identity'].includes(role);
            const allowed=semanticGoalSchema.slots[role]?.kinds??[];
            if(!allowed.includes(kind)||(!kindType[kind]&&kind!=='atom')||structural!==(literal!==undefined)||
                literal!==undefined&&(!literal.length||literal.length>120))
                throw Error('Invalid capture type');
        }
        const slots=new Map(shape.slots.map(slot=>[slot.role,slot]));
        function check(expr,expected){
            if(expr.role){
                const slot=slots.get(expr.role);
                if(!slot||slot.literal!==undefined||kindType[slot.kind]!==expected)
                    throw Error('Invalid captured value');
                return;
            }
            const declaration=declarations.get(expr.effect);
            if(declaration?.output!==expected)throw Error('Invalid fragment operation');
            if(Object.keys(expr.args).length!==Object.keys(declaration.inputs).length)
                throw Error('Invalid fragment port arity');
            for(const [port,child] of Object.entries(expr.args)){
                if(!Object.hasOwn(declaration.inputs,port))throw Error('Invalid fragment argument');
                check(child,declaration.inputs[port]);
            }
        }
        check(expression,output);
        const consumed=consumes(expression);
        if(shape.slots.some(slot=>slot.literal===undefined&&!consumed.has(slot.role)))
            throw Error('Unconsumed fragment capture');
        return template;
    });
}

export function expansion(original,world,templates,entries){
    const graph=readOriginal(original),native=nativeCompiler(world,entries),pending=[],fired=[],used=new Set();
    const mark=wire=>wire.slots.forEach((_,i)=>used.add(wire.id+'/'+i));
    const open=(wire,type)=>({concept:openConcept(type),source:world.source,revision:world.revision,job:wire.id});
    function visit(id,type){
        const wire=graph.wires.get(id),shape=pattern(wire),values=byRole(wire);
        const raw=type===setType&&rawRelational(wire,native);
        if(raw){mark(wire);return raw;}
        const matching=templates.filter(fragment=>fragment.output===type&&slotShapeMatches(fragment.shape,shape));
        if(!matching.length){
            pending.push({wire:id,reason:'no-matching-fragment',slots:wire.slots});
            return open(wire,type);
        }
        // Candidate expansions keep all compatible alternatives as native rules.
        mark(wire);
        const childCache=new Map();
        const resolved=matching.map(({expression,output,checks},index)=>{
            fired.push({wire:id,alternative:index,output,checks});
            return fromExpression(expression,wire,native,child=>{
                if(!childCache.has(child))childCache.set(child,visit(child,setType));
                return childCache.get(child);
            });
        });
        return native.alternatives(id,resolved,matching[0].output);
    }
    const root=scopes(graph),slots=byRole(root);
    if(root.type!=='semantic-goal.query'||root.slots.length!==4||slots.concept?.value!=='compare'||
        slots.identity?.value!=='asked'||slots.theme?.kind!=='ref'||slots.standard?.kind!=='ref')
        return {original,pending:[{wire:root.id,reason:'unsupported-root',slots:root.slots}]};
    mark(root);
    const comparison=native.operation('lf-compare',{left:visit(slots.theme.value.$ref,'integer'),right:visit(slots.standard.value.$ref,'integer')});
    const accounted=[...graph.wires.values()].flatMap(wire=>wire.slots.map((slot,i)=>({wire:wire.id,slot,used:used.has(wire.id+'/'+i)})));
    for(const row of accounted){
        if(!row.used&&!pending.some(item=>item.wire===row.wire))
            pending.push({wire:row.wire,reason:'unaccounted-semantic-slot',slots:[row.slot]});
    }
    return {...native.runRequest(comparison),original,pending,fired,accounted};
}
