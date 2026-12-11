import {enumerateRetrievalFrontiers} from '../knowledge/retrieval-frontiers.mjs';
import {actionKey,planNext} from './planner.mjs';
import {assessTool} from './policy.mjs';
import {isData,isGround,isRef,isVar,matchRecord,stableKey,subst} from './terms.mjs';

const concrete=value=>isGround(value)&&!isRef(value)&&
    (isData(value)||value===null||typeof value!=='object'||Object.values(value).every(concrete));

/** Look for established progress on a required branch of the same blocked goal. */
export function planPartialFrontier({catalog,state,goal,blocked,purpose,disabled,excluded,limits,
    frontierLimits,remainingCost,planIntuition,shouldStop}){
    const anchored=pattern=>Object.entries(pattern).some(([key,value])=>
        !['concept','polarity'].includes(key)&&concrete(value));
    if(blocked.status!=='blocked'||!blocked.complete||blocked.failure?.truncated||shouldStop()||
        remainingCost<0||goal.polarity==='negative'||!anchored(goal))return null;
    const open=Object.entries(goal).filter(([,value])=>!concrete(value));
    if(open.some(([,value])=>!isVar(value)))return null;

    const toolById=new Map(catalog.tools.map(tool=>[tool.id,tool]));
    function admissible(tool,args){
        if(tool.kind==='write'||disabled.has(tool.id)||catalog.unavailableTools?.has(tool.id))return false;
        if(concrete(args)&&excluded.has(actionKey(tool,args)))return false;
        if(!assessTool(tool,args,state,catalog,purpose).allowed||!assessTool(tool,args,state,catalog,'query').allowed)return false;
        const env=new Map(tool.params.map(port=>[port.variable,args[port.name]]).filter(([,value])=>value!==undefined));
        return !(catalog.policies?.forbids??[]).some(rule=>rule.tool===tool.id&&
            ['any',purpose,'query'].includes(rule.purpose)&&rule.condition&&!concrete(subst(rule.condition,env)));
    }
    const tools=catalog.tools.filter(tool=>tool.kind!=='write'&&!disabled.has(tool.id)&&!catalog.unavailableTools?.has(tool.id));
    const readCatalog={...catalog,tools};
    const known=pattern=>state.candidates(pattern).some(record=>matchRecord(pattern,record.fact,new Map()));
    const frontier=enumerateRetrievalFrontiers({catalog:readCatalog,state,goal,...frontierLimits,shouldStop,
        admitProvider(id,args,needs,depth,promise){
            const tool=toolById.get(id);
            if(tool&&!admissible(tool,args))return false;
            // A free role is safe only where the matching root contract
            // declares that role as an output, never a missing input.
            if(depth===0&&open.some(([role])=>!tool?.outputs.some(output=>
                isVar(promise[role])&&promise[role].$var===output.variable)))return false;
            return !needs.some(need=>concrete(need)&&known({...need,polarity:need.polarity==='negative'?'positive':'negative'}));
        }});
    if(!frontier.complete||shouldStop())return null;
    const readPlans=[];
    let expansions=limits.maxExpansions;
    for(const branch of frontier.patterns){
        const {wanted,depth,via}=branch;
        if(shouldStop()||expansions<=0)break;
        if(depth===0||wanted.polarity==='negative'||!anchored(branch.pattern)||known(wanted))continue;
        const plan=planNext({catalog:readCatalog,state,goal:wanted,disabled,excluded,purpose:'query',
            limits:{...limits,maxExpansions:expansions},planIntuition,shouldStop});
        expansions-=plan.expansions;
        if(!plan.complete||plan.status!=='planned'||plan.cost>remainingCost||
            plan.nodes.some(node=>!admissible(node.tool,node.args)))continue;
        // A branch with an open input may rank, but cannot authorize reading a
        // substitute subject. Require direct ground bindings for the first call.
        const anchors=Object.entries(branch.pattern).filter(([role])=>!['concept','polarity'].includes(role)).map(([,value])=>stableKey(value));
        if(!Object.values(plan.first.args).some(value=>anchors.includes(stableKey(value))))continue;
        readPlans.push({plan,discovery:{obligation:goal,demand:wanted,via,cost:plan.cost,proof:plan.proof}});
    }
    if(shouldStop())return null;
    return readPlans.sort((a,b)=>a.plan.cost-b.plan.cost||
        stableKey(a.discovery.demand).localeCompare(stableKey(b.discovery.demand)))[0]??null;
}
