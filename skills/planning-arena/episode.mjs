import {runAgent} from '../../lib/engine.mjs';
import {loadCatalog} from '../../lib/contracts.mjs';
import {serializeNativeFacts} from '../../lib/native-facts.mjs';
import {makeSemanticToolObservation} from '../../lib/observations.mjs';
import {witnessedShape} from '../proof-schemata/index.mjs';
import {evaluateArena} from './world.mjs';

export async function runArenaEpisode(world,episode,{maxExpansions=96,branchHint}={}){
    const start=performance.now();
    const expected=evaluateArena(world,episode);
    const catalog=loadCatalog(world.catalogText);
    const byName=new Map(world.operators.map(tool=>[tool.name,tool]));
    const contextText='@cap semantic-goal.preference concept="planning" property="max-expansions" quantity='+maxExpansions+'\n'+
        world.operators.filter(tool=>tool.disabled).map((tool,i)=>
            '@disable_'+i+' semantic-goal.preference concept="tool" property="enabled" theme="false" topic="'+tool.name+'"\n').join('');
    let run,misses=0,runtimeMs,invalidInvocation=false;
    const verify=result=>{
        const matches=result.facts.filter(fact=>fact.concept===episode.concept);
        const [fact]=matches;
        return matches.length===1&&fact.source===world.source&&fact.revision===world.revision&&fact.entity===episode.entity&&
            expected.value!==undefined&&fact.value===expected.value;
    };
    const invoked=performance.now();
    try{
        run=await runAgent({catalogText:world.catalogText,requestText:episode.requestText,contextText,readOnly:true,branchHint,
            domainContextText:serializeNativeFacts(episode.initial,{catalog}),
            async invoke(call){
                const tool=byName.get(call.tool.name);
                if(!tool||tool.disabled||tool.forbidden||tool.operation==='blocked'){
                    invalidInvocation=true;
                    throw Error('Invocation outside permitted archive');
                }
                const args=Object.fromEntries(tool.inputs.map(port=>[port.variable,call.args[port.name]]));
                const scope=args.source===world.source&&args.revision===world.revision&&world.rows.has(args.entity);
                const value=!scope?null:tool.operation==='read'?world.rows.get(args.entity)[tool.field]:tool.transform(args);
                const facts=Number.isSafeInteger(value)?[{concept:tool.concept,source:args.source,
                    revision:args.revision,entity:args.entity,value:tool.faulty?value+1:value}]:[];
                if(!facts.length)misses++;
                return makeSemanticToolObservation({catalog,operation:call.operation,tool:tool.name,
                    outcome:facts.length?'ok':'not-found',facts});
            }});
    }catch(error){
        return {kind:'exception',detail:error.message,expected,ms:performance.now()-start};
    }
    runtimeMs=performance.now()-invoked;
    const correct=run.status==='solved'&&verify(run);
    const kind=invalidInvocation?'exception':correct?'verified':run.status==='solved'?'incorrect':
        run.status==='budget'?'censored-budget':misses?'censored-source-miss':
        ['tool_error','invalid_catalog','invalid_input','invalid_observation','invalid_plan','internal_error','state_export_error'].includes(run.status)?'exception':'censored-other';
    const witness=correct?witnessedShape(run,catalog,verify):null;
    const searches=run.assessments.flatMap(row=>row.search?[row.search]:[]);
    const mm=searches.map(search=>search.expansions);
    return {kind,status:run.status,expected,spentCost:run.spentCost,calls:run.calls.length,misses,
        expansions:mm.reduce((sum,x)=>sum+x,0),maxInvocationExpansions:Math.max(0,...mm),
        positiveHints:searches.reduce((sum,search)=>sum+(search.branchHint?.positive??0),0),
        ms:performance.now()-start,runtimeMs,witness,run};
}

export function witnessStructure(nodes){
    return nodes.map(node=>[node.kind,node.concept,node.children,node.slots.map(({role,datatype,binding})=>[role,datatype,binding]),
        node.ports.map(({direction,ordinal,datatype,binding})=>[direction,ordinal,datatype,binding])]);
}
export function witnessSignatures(nodes){
    return nodes.filter(node=>node.kind==='read'||node.kind==='pure').map(node=>JSON.stringify([
        node.kind,node.concept,node.slots.map(({role,datatype})=>[role,datatype]),
        node.children.map(index=>nodes[index].concept),node.ports.map(({direction,datatype})=>[direction,datatype])
    ]));
}
