import {serializeCircuit} from '../lib/sop.mjs';
import {writeFile} from 'node:fs/promises';
import {antiUnifyWitnesses,compileProofSchemeHint} from '../skills/proof-schemata/index.mjs';
import {arenaEpisodes,createArenaWorld} from '../skills/planning-arena/world.mjs';
import {runArenaEpisode,witnessSignatures,witnessStructure} from '../skills/planning-arena/episode.mjs';

// The optional trajectory output is a new synthetic data file and remains local.
const args=process.argv.slice(2),asSop=args[0]==='--sop';
const [episodePath,...extras]=asSop?args.slice(1):args;
if(extras.length)throw Error('Usage: node scripts/planning-arena.mjs [--sop] [verified-episodes.jsonl]');
const protocol={
    fit:{count:18,firstSeed:100},dev:{count:18,firstSeed:10000},structure:{count:9,firstSeed:20000},
    maxExpansions:96
};
const collected=[],observed=[];
const key=nodes=>JSON.stringify(witnessStructure(nodes));
const mean=(values)=>values.length?values.reduce((sum,x)=>sum+x,0)/values.length:0;
const median=values=>values.length?values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)]:0;
const round=value=>Math.round(value*1000)/1000;
let hints;

async function partition(split,paired=false){
    const {count,firstSeed}=protocol[split],pairs=[];
    for(let index=0;index<count;index++){
        const world=createArenaWorld(firstSeed+index,{split,structural:split==='structure'});
        for(const episode of arenaEpisodes(world)){
            const options={maxExpansions:protocol.maxExpansions};
            const arms=paired?(episode.index%2===0?['off','on']:['on','off']):['off'];
            const results={concept:episode.concept};
            for(const arm of arms){
                const row=await runArenaEpisode(world,episode,{...options,...(arm==='on'&&{branchHint:hints})});
                results[arm]=row;
                if(row.witness)observed.push({split,arm,witness:row.witness});
                if(episodePath&&row.kind==='verified'&&arm==='off'){
                    const {run}=row;
                    collected.push(JSON.stringify({split,eligibleForFit:split==='fit',seed:world.seed,episode:episode.index,goal:episode.requestText,
                        initial:episode.initial,expected:row.expected,cost:run.spentCost,
                        calls:run.calls,observations:run.observations,trace:run.traceText,
                        ...(row.witness&&{scheme:witnessStructure(row.witness)})}));
                }
            }
            pairs.push(results);
        }
    }
    return pairs;
}

function summary(rows){
    const counts={};
    const verified=rows.filter(row=>row.kind==='verified');
    const comparable=verified.filter(row=>row.expected.optimum!==null);
    const costs=comparable.map(row=>row.spentCost-row.expected.optimum);
    const witnesses=rows.filter(row=>row.witness).map(row=>row.witness);
    const runtime=rows.map(row=>row.runtimeMs??0);
    for(const row of rows)counts[row.kind]=(counts[row.kind]??0)+1;
    return {episodes:rows.length,counts,oracleReachable:rows.filter(row=>row.expected.optimum!==null).length,
        optimalVerified:costs.filter(x=>x===0).length,aboveOptimumVerified:costs.filter(x=>x>0).length,
        belowOptimumVerified:costs.filter(x=>x<0).length,meanVerifiedCostExcess:round(mean(costs)),
        witnessCount:witnesses.length,distinctDags:new Set(witnesses.map(key)).size,
        distinctSignatures:new Set(witnesses.flatMap(witnessSignatures)).size,
        cumulativeExpansions:rows.reduce((sum,row)=>sum+(row.expansions??0),0),
        maxInvocationExpansions:Math.max(0,...rows.map(row=>row.maxInvocationExpansions??0)),
        positiveHintBranches:rows.reduce((sum,row)=>sum+(row.positiveHints??0),0),
        medianRuntimeMs:round(median(runtime)),runtimeEpisodesPerSecond:round(1000*rows.length/runtime.reduce((a,b)=>a+b,0))};
}

const start=performance.now();
const fit=await partition('fit');
const grouped=new Map();
for(const {off} of fit){
    if(!off.witness)continue;
    const id=key(off.witness),group=grouped.get(id)??[];
    group.push(off.witness);
    grouped.set(id,group);
}
const templates=[...grouped.entries()].filter(([,examples])=>examples.length>=2)
    .sort(([a,left],[b,right])=>right.length-left.length||(a<b?-1:a>b?1:0))
    .slice(0,8).map(([,examples])=>antiUnifyWitnesses(examples.slice(0,16)));
hints=compileProofSchemeHint(templates);
const dev=await partition('dev',true),structure=await partition('structure',true);
function compare(pairs){
    return {off:summary(pairs.map(row=>row.off)),on:summary(pairs.map(row=>row.on)),
        verifiedGains:pairs.filter(({off,on})=>off.kind!=='verified'&&on.kind==='verified').length,
        verifiedLosses:pairs.filter(({off,on})=>off.kind==='verified'&&on.kind!=='verified').length};
}
const families=observed.filter(row=>row.arm==='off');
const fitShapes=new Set(families.filter(row=>row.split==='fit').map(row=>key(row.witness)));
const report={protocol,fit:summary(fit.map(row=>row.off)),dev:compare(dev),structure:compare(structure),
    heldoutTopology:compare(structure.filter(row=>row.concept==='answer-shared')),
    templateCount:templates.length,fitRepeatableFamilies:[...grouped.values()].filter(rows=>rows.length>=2).length,
    allDistinctDags:new Set(families.map(row=>key(row.witness))).size,
    allDistinctSignatures:new Set(families.flatMap(row=>witnessSignatures(row.witness))).size,
    structureExtractedRunsOutsideFit:families.filter(row=>row.split==='structure'&&!fitShapes.has(key(row.witness))).length,
    verifiedTrajectoryRecords:collected.length,wallMs:round(performance.now()-start)};
if(episodePath)await writeFile(episodePath,collected.join('\n')+'\n',{flag:'wx'});
function assessment(data){
    const ref=$ref=>({$ref});
    const outline=[{id:ref('assessment'),type:'arena-assessment.summary',budget:data.protocol.maxExpansions,
        templates:data.templateCount,fit_repeatable:data.fitRepeatableFamilies,all_dags:data.allDistinctDags,
        all_signatures:data.allDistinctSignatures,unseen_extracted_runs:data.structureExtractedRunsOutsideFit,
        collected_verified:data.verifiedTrajectoryRecords,fit_verified:data.fit.counts.verified,
        elapsed_us:Math.round(data.wallMs*1000)}];
    for(const [split,arms] of Object.entries({fit:{off:data.fit},dev:data.dev,structure:data.structure,unseen:data.heldoutTopology})){
        for(const arm of ['off','on']){
            const row=arms[arm];
            if(!row)continue;
            const count=name=>row.counts[name]??0;
            outline.push({id:ref(split+'_'+arm),type:'arena-assessment.run',split,hint:arm,
                episodes:row.episodes,verified:count('verified'),incorrect:count('incorrect'),
                misses:count('censored-source-miss'),budget_exits:count('censored-budget'),
                other_censored:count('censored-other'),exceptions:count('exception'),oracle_reachable:row.oracleReachable,
                optimal:row.optimalVerified,above_optimum:row.aboveOptimumVerified,below_optimum:row.belowOptimumVerified,
                witnesses:row.witnessCount,dags:row.distinctDags,signatures:row.distinctSignatures,
                expansions:row.cumulativeExpansions,max_expansions:row.maxInvocationExpansions,
                positive_hints:row.positiveHintBranches,median_runtime_us:Math.round(row.medianRuntimeMs*1000),
                throughput_milli_hz:Math.round(row.runtimeEpisodesPerSecond*1000)});
        }
    }
    for(const [split,family] of Object.entries(data.protocol))if(split!=='maxExpansions')
        outline.push({id:ref(split+'_seeds'),type:'arena-assessment.partition',split,first_seed:family.firstSeed,worlds:family.count});
    return serializeCircuit(outline);
}
console.log(asSop?assessment(report).trimEnd():JSON.stringify(report,null,2));
