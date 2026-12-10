import {readFile,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {sourceRankInputs,proposalScore} from './index.mjs';
import {residualBound,residualScore,standardize} from './residual-score.mjs';
import {digest,quacPanels,positiveSentences} from './corpus.mjs';
import first from './weights.mjs';

const [mode,file,input,output] = process.argv.slice(2);
if (!['fit','freeze','score'].includes(mode) || !output)
  throw Error('Usage: node residual.mjs fit|freeze|score QUAC_TRAIN.json INPUT_OR_- OUTPUT');
const began=performance.now();
const raw=await readFile(file);
const panels=quacPanels(JSON.parse(raw).data);
const methods={
  lexical:row=>row.lexical,history:row=>row.history,
  first:row=>proposalScore(row.features,first.full),
  noTemporal:row=>proposalScore(row.features,first.noTemporal),
};

function group(row, labels=true){
  const candidates=sourceRankInputs(row);
  if(candidates.length<2)return null;
  if(!labels)return {candidates};
  const positive=positiveSentences(row,candidates);
  if(!positive.length)return null;
  const target=candidates[positive[0]];
  const remaining=candidates.filter(candidate=>!positive.includes(candidate.index));
  const top=(property,limit)=>[...remaining].sort((a,b)=>b[property]-a[property]||a.index-b.index).slice(0,limit);
  if(!remaining.length)return null;
  const seed=Number.parseInt(row.order.slice(0,8),16);
  const negatives=[...new Set([...top('lexical',2),...top('history',1),...top('proximity',2),remaining[seed%remaining.length]])];
  return {candidates,positive,target,negatives,hard:top('lexical',1)[0]};
}
const select=(rows,score)=>[...rows].sort((a,b)=>score(b)-score(a)||a.index-b.index).slice(0,3).map(row=>row.index);

if(mode==='fit'){
  const side=article=>Number.parseInt(digest('dialogue-evidence-ranking/residual1/article/'+article).slice(0,2),16)<32;
  const train=panels.fit.filter(row=>!side(row.article)).slice(0,12000).map(row=>group(row)).filter(Boolean);
  const dev=panels.fit.filter(row=>side(row.article)).slice(0,1000).map(row=>group(row)).filter(Boolean);
  const sums=new Array(25).fill(0), squares=sums.slice();
  let count=0;
  for(const {target,negatives} of train)for(const row of [target,...negatives]){
    count++;
    for(let j=0;j<sums.length;j++){sums[j]+=row.features[j];squares[j]+=row.features[j]**2;}
  }
  const center=sums.map(value=>value/count);
  const scale=squares.map((value,j)=>Math.max(.03,Math.sqrt(Math.max(0,value/count-center[j]**2))));
  const weights=sums.map(()=>0);
  const model={version:2,quacSha256:digest(raw),bound:residualBound,center,scale,weights,
    trainCases:train.length,devCases:dev.length};
  const features=row=>({x:standardize(row.features,model),base:row.history});
  const encoded=train.map(({target,negatives})=>({p:features(target),n:negatives.map(features)}));
  const velocity=weights.slice(), variance=weights.slice();
  for(let step=1;step<=160;step++){
    const gradient=weights.map(()=>0);
    for(const {p,n} of encoded){
      const tp=Math.tanh(proposalScore(p.x,weights));
      for(const q of n){
        const tq=Math.tanh(proposalScore(q.x,weights));
        const slope=-residualBound/(n.length*(1+Math.exp(p.base-q.base+residualBound*(tp-tq))));
        for(let j=0;j<weights.length;j++)gradient[j]+=slope*((1-tp*tp)*p.x[j]-(1-tq*tq)*q.x[j]);
      }
    }
    for(let j=0;j<weights.length;j++){
      const g=gradient[j]/train.length+.004*weights[j];
      velocity[j]=.9*velocity[j]+.1*g;
      variance[j]=.999*variance[j]+.001*g*g;
      weights[j]-=.05*(velocity[j]/(1-.9**step))/(Math.sqrt(variance[j]/(1-.999**step))+1e-8);
    }
  }
  const round=value=>Number(value.toFixed(8));
  model.center=model.center.map(round); model.scale=model.scale.map(round); model.weights=model.weights.map(round);
  const examined={...methods,residual:row=>residualScore(row,model)};
  function audit(groups){
    const tally=Object.fromEntries(Object.keys(examined).map(method=>[method,{loss:0,top1:0,top3:0}]));
    let hardLength=0,targetLength=0,hardLexical=0,targetLexical=0,ties=0;
    for(const {target,hard,candidates,positive,negatives} of groups){
      targetLength+=target.end-target.start; hardLength+=hard.end-hard.start;
      hardLexical+=hard.lexical; targetLexical+=target.lexical;
      ties+=Number(new Set(candidates.map(row=>row.lexical)).size===1);
      for(const [method,score] of Object.entries(examined)){
        const ranked=select(candidates,score);
        tally[method].loss+=negatives.reduce((sum,negative)=>sum+
          Math.log1p(Math.exp(score(negative)-score(target))),0)/negatives.length/groups.length;
        tally[method].top1+=Number(positive.includes(ranked[0]));
        tally[method].top3+=Number(ranked.some(index=>positive.includes(index)));
      }
    }
    const n=groups.length;
    return {n,tally,ties,targetLength:targetLength/n,hardLength:hardLength/n,
      targetLexical:targetLexical/n,hardLexical:hardLexical/n};
  }
  const oldHeldArticles=new Set(panels.held.slice(0,1000).map(row=>row.article));
  const newHeld=panels.held.filter(row=>!oldHeldArticles.has(row.article));
  await writeFile(output,JSON.stringify(model,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({train:audit(train),dev:audit(dev),newHeldCandidates:newHeld.length,
    scale,seconds:(performance.now()-began)/1000}));
}else{
  const used=new Set(panels.held.slice(0,1000).map(row=>row.article));
  const selected=panels.held.filter(row=>!used.has(row.article)).slice(0,1000);
  const byID=new Map(selected.map(row=>[row.id,row]));
  if(mode==='freeze'){
    const bytes=await readFile(input),model=JSON.parse(bytes);
    if(model.quacSha256!==digest(raw))throw Error('Wrong corpus for frozen weights');
    const rankers={...methods,residual:row=>residualScore(row,model)};
    const ranks=[];
    for(const row of selected){
      const item=group(row,false);
      if(!item)continue;
      const {candidates}=item;
      ranks.push({id:row.id,spans:candidates.map(({start,end})=>[start,end]),
        chosen:Object.fromEntries(Object.entries(rankers).map(([method,score])=>[method,select(candidates,score)]))});
    }
    await writeFile(output,JSON.stringify({model:digest(bytes),quac:digest(raw),ranks}),{flag:'wx'});
  }else{
    const bytes=await readFile(input), frozen=JSON.parse(bytes);
    if(frozen.quac!==digest(raw))throw Error('Wrong corpus for ranks');
    const stats={turns:frozen.ranks.length,usable:0,articles:new Set(),metrics:{}};
    for(const rank of frozen.ranks){
      const row=byID.get(rank.id);
      if(!row)throw Error('Rank outside reserved rows');
      stats.articles.add(row.article);
      const labels=positiveSentences(row,rank.spans.map(([start,end],index)=>({start,end,index})));
      if(!labels.length)continue;
      stats.usable++;
      for(const [method,selection] of Object.entries(rank.chosen)){
        const value=stats.metrics[method]??={top1:0,top3:0};
        value.top1+=Number(labels.includes(selection[0]));
        value.top3+=Number(selection.some(index=>labels.includes(index)));
      }
    }
    stats.articles=stats.articles.size;
    const payload={model:frozen.model,frozen:digest(bytes),...stats};
    await writeFile(output,JSON.stringify(payload,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify(payload,null,2));
  }
}
