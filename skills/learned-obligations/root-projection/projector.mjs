import {loadCatalog} from '../../../lib/contracts.mjs';
import {checkSemanticGoal,semanticGoalSchema} from '../../../lib/semantic-goal.mjs';
import {parseSop,serializeCircuit,validateWires} from '../../../lib/sop.mjs';
import {isVar,stableKey} from '../../../lib/terms.mjs';
import {emitSemantic} from '../../../lib/values.mjs';
import {fragmentSchemas} from '../schema.mjs';

const scopeKeys=['source','revision','job'];
const ref=$ref=>({$ref});
const variable=$var=>({$var});
const same=(left,right)=>stableKey(left)===stableKey(right);
const schema=(fields)=>({open:false,fields:Object.fromEntries(Object.entries(fields).map(([key,type])=>
    [key,{type:type.replace(/\?$/u,''),required:!type.endsWith('?')}]))});
const atomicSchemas={
    'atomic.pattern':schema({wire_type:'string',effect:'string'}),
    'atomic.slot':schema({owner:'ref',role:'string',kind:'string',literal:'string?',port:'string?'})
};
function checkedWires(text,schemas,prefix){
    if(typeof text!=='string'||text.length>512000)throw Error('Oversized fragment declarations');
    const {wires}=parseSop(text);
    if(wires.length>2048||wires.some(wire=>!wire.type.startsWith(prefix))||validateWires(wires,schemas).length)
        throw Error('Invalid closed method declarations');
    return wires;
}
function readTemplates(learnedText,atomicText){
    const learned=checkedWires(learnedText,fragmentSchemas,'fragment.');
    const atomic=checkedWires(atomicText,atomicSchemas,'atomic.');
    const templates=[];
    for(const [rows,prefix] of [[learned,'fragment'],[atomic,'atomic']]){
        const used=new Set();
        for(const root of rows.filter(wire=>wire.type===prefix+'.pattern')){
            const owned=rows.filter(row=>row.owner?.$ref===root.id.$ref);
            const slots=owned.filter(row=>row.type===prefix+'.slot').map(({role,kind,literal,id,port})=>{
                const slot=semanticGoalSchema.slots[role];
                const kindAllowed=slot?.kinds.includes(kind)||kind==='atom'&&slot?.options.includes(literal);
                if(!kindAllowed||literal!==undefined&&(typeof literal!=='string'||!literal||kind==='ref'))
                    throw Error('Invalid declared semantic slot');
                used.add(id.$ref);
                return {role,kind,...(literal!==undefined&&{literal}),...(port&&{port})};
            });
            if(new Set(slots.map(slot=>slot.role)).size!==slots.length||!slots.some(slot=>slot.role==='concept'&&slot.literal))
                throw Error('Invalid fragment slot ownership');
            used.add(root.id.$ref);
            const seen=new Set();
            function tree(id){
                const row=owned.find(candidate=>candidate.id.$ref===id&&candidate.type==='fragment.step');
                if(!row||seen.has(id)||seen.size>=5)throw Error('Invalid learned expression');
                seen.add(id);used.add(id);
                const ports=owned.filter(candidate=>candidate.type==='fragment.port'&&candidate.step.$ref===id);
                return {effect:row.effect,args:argumentsMap(ports.map(port=>{
                    if(Boolean(port.capture)===Boolean(port.from))throw Error('Invalid learned argument');
                    used.add(port.id.$ref);
                    return [port.name,port.capture?{capture:port.capture}:tree(port.from.$ref)];
                }))};
            }
            if(prefix==='fragment'&&(!Number.isSafeInteger(root.checks)||root.checks<1))throw Error('Missing fit witness count');
            const expression=prefix==='atomic'?{effect:root.effect,args:argumentsMap(slots.flatMap(slot=>
                slot.port?[[slot.port,{capture:slot.role}]]:[]))}:tree(root.entry.$ref);
            if(prefix==='fragment'&&seen.size<2)throw Error('Expected connected learned method');
            if(prefix==='atomic'&&slots.some(slot=>Boolean(slot.port)===Boolean(slot.literal)))
                throw Error('Every atomic slot must be tested or bound');
            templates.push({id:root.id.$ref,origin:prefix,type:root.wireType??root.wire_type,output:root.output,
                slots:slots.map(({port,...slot})=>slot),expression});
        }
        if(used.size!==rows.length)throw Error('Orphan method declaration');
    }
    return templates;
}
function argumentsMap(pairs){
    const result=Object.fromEntries(pairs);
    if(Object.keys(result).length!==pairs.length)throw Error('Duplicate argument binding');
    return result;
}
function signatures(catalog,effects){
    const result=new Map();
    for(const tool of catalog.tools){
        if(tool.kind==='write'||tool.executable)continue;
        for(const effect of tool.provides){
            if(!effects.has(effect.concept)||!scopeKeys.every(key=>isVar(effect[key])))continue;
            const output=catalog.facts.get(effect.concept)?.slots.value?.datatype;
            if(!output||!tool.outputs.some(port=>effect.value?.$var===port.variable&&port.datatype===output))continue;
            const args={};
            let valid=true;
            for(const port of tool.params){
                const key=Object.keys(effect).find(key=>key!=='value'&&effect[key]?.$var===port.variable);
                if(scopeKeys.includes(key))continue;
                if(key){args[port.name]={type:port.datatype,field:key};continue;}
                const links=tool.needs.flatMap(need=>{
                    const definition=catalog.facts.get(need.concept);
                    return definition?.mode==='derived'&&Object.keys(definition.slots).length===4&&
                        scopeKeys.every(key=>need[key]?.$var===effect[key].$var)&&need.value?.$var===port.variable&&
                        definition.slots.value?.datatype===port.datatype?[need.concept]:[];
                });
                if(links.length!==1){valid=false;break;}
                args[port.name]={type:port.datatype,need:links[0]};
            }
            if(!valid)continue;
            const signature={output,args};
            if(!result.has(effect.concept))result.set(effect.concept,signature);
            else if(!same(result.get(effect.concept),signature))result.set(effect.concept,null);
        }
    }
    return result;
}
function prepare(templates,catalog){
    const effects=new Set();
    function collect(expr){if(expr.effect){effects.add(expr.effect);Object.values(expr.args).forEach(collect);}}
    templates.forEach(row=>collect(row.expression));
    const declared=signatures(catalog,effects);
    return templates.map(template=>{
        const captures=new Map(),slots=new Map(template.slots.map(slot=>[slot.role,slot]));
        let available=true;
        function annotate(expr,expected){
            if(expr.capture){
                const slot=slots.get(expr.capture);
                if(!slot||slot.literal!==undefined||captures.has(expr.capture)&&captures.get(expr.capture)!==expected.type||
                    Boolean(expected.need)!==(slot.kind==='ref')||
                    slot.kind==='string'&&expected.type!=='string'||slot.kind==='integer'&&expected.type!=='integer'||
                    slot.kind==='atom')throw Error('Invalid typed semantic capture');
                captures.set(expr.capture,expected.type);
                return {...expr,datatype:expected.type};
            }
            const signature=declared.get(expr.effect);
            if(!signature){available=false;return expr;}
            if(expected&&(!expected.need||expected.type!==signature.output)||
                !same(Object.keys(expr.args).sort(),Object.keys(signature.args).sort()))
                throw Error('Incompatible native fragment ports');
            return {...expr,signature,args:Object.fromEntries(Object.entries(expr.args).map(([name,child])=>
                [name,annotate(child,signature.args[name])]))};
        }
        const expression=annotate(template.expression);
        if(available&&(template.output&&template.output!==expression.signature.output||
            template.slots.some(slot=>slot.literal===undefined&&!captures.has(slot.role))))
            throw Error('Unaccounted semantic capture or incompatible method result');
        return {...template,expression,available,output:expression.signature?.output??template.output};
    });
}

export function createFragmentProjector({learnedText='',atomicText,catalog,limits={}}){
    const installed=typeof catalog==='string'?loadCatalog(catalog):catalog;
    const templates=prepare(readTemplates(learnedText,atomicText),installed);
    const maxNodes=limits.maxNodes??64,maxDepth=limits.maxDepth??32,maxWork=limits.maxWork??1024;
    if(![maxNodes,maxDepth,maxWork].every(bound=>Number.isSafeInteger(bound)&&bound>0&&bound<=4096))
        throw Error('Invalid projection limits');
    return {project(original,{source,revision,outputType}={}){
        const checked=checkSemanticGoal(original);
        if(!checked.ok)return {original,status:'invalid',findings:checked.findings,pending:[]};
        if(![source,revision].every(key=>typeof key==='string'&&key.length>0&&key.length<=2048))
            throw Error('Explicit bounded source scope required');
        const nodes=new Map(checked.wires.map(wire=>[wire.id,wire]));
        const rows=[],memo=new Map(),active=new Set(),seen=new Set(),accounted=new Set(),pending=[],applications=[];
        let serial=0,work=0;
        function put(type,fields){
            const id=ref('rootproj_'+ ++serial);rows.push({id,type,...fields});return id;
        }
        function bind(head,wanted){
            const rule=put('rule.spec',{name:'rootproj-link-'+serial});
            const need=put('kb.pattern',{...wanted,value:variable('value')});
            const effect=put('kb.pattern',{...head,value:variable('value')});
            put('rule.when',{rule,order:1,pattern:need});put('rule.then',{rule,pattern:effect});
        }
        function fail(wire,reason,expectedType){
            pending.push({wire:wire.id,reason,expectedType,slots:wire.slots});
            return null;
        }
        function visit(id,type,depth){
            const wire=nodes.get(id);
            if(!wire)return null;
            const key=stableKey([id,type??null]);
            if(active.has(id))return fail(wire,'cyclic-frontier',type);
            if(memo.has(key))return memo.get(key);
            if(depth>maxDepth||nodes.size>maxNodes||++work>maxWork)return fail(wire,'projection-budget',type);
            seen.add(id);
            const slots=new Map(wire.slots.map(slot=>[slot.key,slot]));
            if(slots.size!==wire.slots.length)return fail(wire,'repeated-semantic-role',type);
            const matches=templates.filter(row=>row.type===wire.type&&row.slots.length===wire.slots.length&&
                row.slots.every(slot=>slots.get(slot.role)?.kind===slot.kind&&
                    (slot.literal===undefined||slots.get(slot.role).value===slot.literal)));
            const eligible=matches.filter(row=>row.available&&(!type||row.output===type));
            if(eligible.length!==1)return fail(wire,eligible.length?'ambiguous-method':matches.length?
                matches.some(row=>row.available)?'frontier-type-mismatch':'missing-compatible-effect':'unmatched-semantic-slots',type);
            const [method]=eligible;
            active.add(id);
            function instantiate(expr,depth){
                if(depth>maxDepth||++work>maxWork)return fail(wire,'projection-budget',type);
                if(expr.capture){
                    const slot=slots.get(expr.capture);
                    return slot.kind==='ref'?visit(slot.value.$ref,expr.datatype,depth+1):slot.value;
                }
                const wanted={concept:expr.effect,source,revision,job:'query-'+ ++serial};
                for(const [name,child] of Object.entries(expr.args)){
                    const value=instantiate(child,depth+1),port=expr.signature.args[name];
                    if(value===null)return null;
                    if(port.need)bind({concept:port.need,source,revision,job:wanted.job},value);
                    else wanted[port.field]=value;
                }
                return wanted;
            }
            const wanted=instantiate(method.expression,depth);
            active.delete(id);
            memo.set(key,wanted);
            if(wanted){
                accounted.add(id);
                applications.push({wire:id,method:method.id,origin:method.origin,output:method.output});
            }
            return wanted;
        }
        const root=visit(checked.root,outputType,0);
        for(const [id,wire] of nodes)if(!seen.has(id))fail(wire,'unaccounted-semantic-node');
        const consumed=[...accounted].flatMap(id=>nodes.get(id).slots.map((slot,index)=>({wire:id,index,...slot})));
        const result={original,pending,applications,consumed};
        if(!root||pending.length)return {...result,status:'pending'};
        const intent=put('goal.intent',{concept:'establish-root-projection'});
        const pattern=put('kb.pattern',root);
        put('goal.want',{intent,order:1,pattern});
        const preferences=[['expansions','max-expansions',limits.maxExpansions??2048],
            ['solutions','max-solutions',limits.maxSolutions??64],['depth','max-depth',limits.plannerDepth??32]];
        const requestText=emitSemantic([
            {id:ref('root'),type:'semantic-goal.task',concept:'establish-root-projection',agent:'assistant',
                given:preferences.map(([id])=>ref(id))},
            ...preferences.map(([id,property,quantity])=>({id:ref(id),type:'semantic-goal.preference',
                concept:'planning',property,quantity}))
        ]);
        return {...result,status:'projected',root,requestText,catalogExtension:serializeCircuit(rows)};
    }};
}
