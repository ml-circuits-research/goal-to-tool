import {runAgent} from '../../lib/engine.mjs';
import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {unboxData} from '../../lib/terms.mjs';
import {serializeCircuit} from '../../lib/sop.mjs';
import {emitSemantic} from '../../lib/values.mjs';
import {alternativeConcept,inputConcept,internal,ref} from './world.mjs';

const variable=$var=>({$var});
const scopeKeys=['source','revision','job'];
export function readOriginal(text){
    const checked=checkSemanticGoal(text);
    if(!checked.ok)throw Error('Invalid original SG '+JSON.stringify(checked.findings));
    return {root:checked.root,wires:new Map(checked.wires.map(wire=>[wire.id,wire]))};
}

export function nativeCompiler(scope,entries){
    const signatures=new Map(entries.map(entry=>[entry.effect,entry]));
    const rows=[];
    let serial=0;
    function put(type,fields){
        const id=ref('lf_'+ ++serial);
        rows.push({id,type,...fields});
        return id;
    }
    function need(conclusion,premise){
        const rule=put('rule.spec',{name:'lf-bind-'+serial});
        const body=put('kb.pattern',premise);
        const head=put('kb.pattern',conclusion);
        put('rule.when',{rule,order:1,pattern:body});
        put('rule.then',{rule,pattern:head});
    }
    function operation(effect,argumentsByPort){
        const {inputs}=signatures.get(effect);
        const root={concept:effect,source:scope.source,revision:scope.revision,job:'job-'+ ++serial};
        for(const [key,type] of Object.entries(inputs)){
            if(internal(key)){
                const {concept,...obligation}=argumentsByPort[key];
                need({concept:inputConcept(key,type),...Object.fromEntries(scopeKeys.map(key=>[key,root[key]])),
                    value:variable('value')},{concept,...obligation,value:variable('value')});
            }else root[key]=argumentsByPort[key];
        }
        return root;
    }
    function alternatives(id,choices,datatype){
        if(choices.length===1)return choices[0];
        const head={concept:alternativeConcept(datatype),source:scope.source,revision:scope.revision,job:id};
        for(const choice of choices)need({...head,value:variable('value')},{...choice,value:variable('value')});
        return head;
    }
    function runRequest(root){
        const intent=put('goal.intent',{concept:'execute-fragment-experiment'});
        const pattern=put('kb.pattern',root);
        put('goal.want',{intent,order:1,pattern});
        const requestText=emitSemantic([{id:ref('root'),type:'semantic-goal.task',
            concept:'execute-fragment-experiment',agent:'assistant',
            given:[ref('lf_expansions'),ref('lf_solutions'),ref('lf_depth')]},
        ...[['expansions','max-expansions',2048],['solutions','max-solutions',64],['depth','max-depth',32]]
            .map(([id,property,quantity])=>({id:ref('lf_'+id),type:'semantic-goal.preference',
                concept:'planning',property,quantity}))]);
        return {catalogExtension:serializeCircuit(rows),requestText,root};
    }
    return {operation,runRequest,alternatives};
}

export async function execute(installed,request,limits){
    const {catalogText,invoke}=installed.extend(request.catalogExtension);
    const start=performance.now();
    const run=await runAgent({catalogText,requestText:request.requestText,invoke,limits,readOnly:true});
    const elapsedMs=performance.now()-start;
    const observation=run.facts.find(row=>Object.entries(request.root).every(([key,value])=>row[key]===value));
    return {status:run.status,elapsedMs,value:unboxData(observation?.value),
        expansions:run.assessments.reduce((sum,row)=>sum+(row.search?.expansions??0),0),
        proof:run.assessments.at(-1)?.objective?.trace,
        plans:run.plans,observations:run.observations,finalFact:observation,calls:run.calls};
}
