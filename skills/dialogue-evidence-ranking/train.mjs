import {readFile,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {sourceRankInputs,proposalScore,temporalIndices} from './index.mjs';
import {digest,quacPanels,positiveSentences} from './corpus.mjs';

const [quac,output] = process.argv.slice(2);
if (!output) throw Error('Usage: node train.mjs QUAC_TRAIN.json MODEL.json');
const began=performance.now();
const raw=await readFile(quac);
const {fit}=quacPanels(JSON.parse(raw).data);
const examples=[];
let eligible=0;
for(const row of fit.slice(0,12000)){
  const candidates=sourceRankInputs(row);
  if(candidates.length<2)continue;
  const positive=positiveSentences(row,candidates);
  if(!positive.length)continue;
  const target=candidates[positive[0]];
  const remaining=candidates.filter(candidate=>!positive.includes(candidate.index));
  const top=(property,limit)=>[...remaining].sort((a,b)=>b[property]-a[property]||a.index-b.index).slice(0,limit);
  const seed=Number.parseInt(row.order.slice(0,8),16);
  const random=remaining.length ? [remaining[seed%remaining.length]] : [];
  const negatives=[...new Set([...top('lexical',2),...top('history',1),...top('proximity',2),...random])];
  if(!negatives.length)continue;
  eligible++;
  for(const negative of negatives)
    examples.push({weight:1/negatives.length,difference:target.features.map((v,i)=>v-negative.features[i])});
}

// Pairwise logistic loss with fixed full-batch Adam and L2 regularization.
function fitWeights(excluded=new Set()){
  const weights=new Array(25).fill(0), second=weights.slice(), first=weights.slice();
  const magnitude=.006;
  for(let epoch=1;epoch<=160;epoch++){
    const gradient=new Array(weights.length).fill(0);
    for(const {difference,weight} of examples){
      const error=-weight/(1+Math.exp(proposalScore(difference,weights)));
      for(let j=0;j<weights.length;j++)gradient[j]+=error*difference[j];
    }
    for(let j=0;j<weights.length;j++){
      if(excluded.has(j))continue;
      const slope=gradient[j]/eligible+magnitude*weights[j];
      first[j]=.9*first[j]+.1*slope;
      second[j]=.999*second[j]+.001*slope*slope;
      weights[j]-=.075*(first[j]/(1-.9**epoch))/(Math.sqrt(second[j]/(1-.999**epoch))+1e-8);
    }
  }
  return weights.map(weight=>Number(weight.toFixed(8)));
}
const pack={version:1,quacSha256:digest(raw),cases:eligible,pairs:examples.length,
  full:fitWeights(),noTemporal:fitWeights(new Set(temporalIndices))};
await writeFile(output,JSON.stringify(pack,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({data:pack.quacSha256,cases:eligible,pairs:examples.length,seconds:(performance.now()-began)/1000}));
