import {readFile,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {sourceRankInputs,proposalScore} from './index.mjs';
import {digest,eligible,positiveSentences,quacPanels} from './corpus.mjs';

const [mode,quac,coqa,rounds,input,output] = process.argv.slice(2);
if (!output || !['freeze','score'].includes(mode))
  throw Error('Usage: node evaluate.mjs freeze|score QUAC_TRAIN.json COQA_DEV.json ROUNDS.json MODEL_OR_RANKS OUTPUT');
const raw=await readFile(quac), external=await readFile(coqa), roundBytes=await readFile(rounds);
const held=quacPanels(JSON.parse(raw).data).held.slice(0,1000);
const round=JSON.parse(roundBytes).rounds.find(row=>row.round===8);
const wanted=new Set(round.ids);
const coqaRows=[];
for(const story of JSON.parse(external).data){
  if(!wanted.has(story.id))continue;
  const text=story.story, priorQuestions=[];
  for(const question of story.questions){
    const {turn_id:turn,input_text:questionText}=question;
    if(eligible(text,questionText,priorQuestions)){
      const reference=mode==='score' ? story.answers[turn-1] : null;
      const annotation=reference && {text:reference.span_text,answer_start:reference.span_start};
      const aliases=mode==='score'
        ? [story.answers,...Object.values(story.additional_answers)].map(list=>list[turn-1].input_text) : null;
      coqaRows.push({id:story.id,turn,text,question:questionText,priorQuestions:priorQuestions.slice(-3),annotation,aliases});
    }
    priorQuestions.push(questionText);
  }
}
const sets={quac:held,coqa:coqaRows};
const identity={quac:digest(raw),coqa:digest(external),round:round.sampleSha256};
const tuple = row => [row.id,row.turn].join('#');
const normalize = text => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ')??'';

if(mode==='freeze'){
  const modelBytes=await readFile(input);
  const model=JSON.parse(modelBytes);
  if(model.quacSha256!==identity.quac)throw Error('Training corpus mismatch');
  const rankings={};
  for(const [name,rows] of Object.entries(sets)){
    rankings[name]=[];
    for(const row of rows){
      const began=performance.now();
      const candidates=sourceRankInputs(row);
      if(candidates.length<2)continue;
      const methods={
        lexical:row=>row.lexical,
        proximity:row=>row.proximity,
        lexicalHistory:row=>row.history,
        noTemporal:row=>proposalScore(row.features,model.noTemporal),
        full:row=>proposalScore(row.features,model.full),
      };
      const selected=Object.fromEntries(Object.entries(methods).map(([method,score])=>[method,
        [...candidates].sort((a,b)=>score(b)-score(a)||a.index-b.index).slice(0,3).map(row=>row.index)]));
      rankings[name].push({key:tuple(row),selected,spans:candidates.map(({start,end})=>[start,end]),
        ms:performance.now()-began});
    }
  }
  const artifact={identity,model:digest(modelBytes),rankings};
  await writeFile(output,JSON.stringify(artifact),{flag:'wx'});
  console.log(JSON.stringify({identity,model:artifact.model,rankDigest:digest(JSON.stringify(artifact)),
    panels:Object.fromEntries(Object.entries(rankings).map(([k,rows])=>[k,rows.length]))}));
}else{
  const rankBytes=await readFile(input);
  const {identity:verified,model,rankings}=JSON.parse(rankBytes);
  if(JSON.stringify(verified)!==JSON.stringify(identity))throw Error('Scoring corpus mismatch');
  const results={identity,model,ranks:digest(rankBytes),panels:{}};
  for(const [name,rows] of Object.entries(sets)){
    const byId=new Map(rows.map(row=>[tuple(row),row]));
    const metrics={}, times=[];
    let answerable=0,aliasesAvailable=0,excludedRoleAlias=0,noUsableRationale=0;
    for(const rank of rankings[name]){
      const row=byId.get(rank.key);
      if(!row)throw Error('Frozen rank row missing');
      const sentences=rank.spans.map(([start,end],index)=>({start,end,index,text:row.text.slice(start,end)}));
      const cited=positiveSentences(row,sentences);
      if(!cited.length)noUsableRationale++;
      else answerable++;
      // Polarity labels and unknown are not extractive aliases.
      const aliases=(row.aliases??[]).map(normalize).filter(value=>value && !/^(?:yes|no|unknown|cannotanswer)$/u.test(value));
      if(row.aliases && !aliases.length)excludedRoleAlias++;
      const literal=sentences.filter(sentence=>aliases.some(alias=>(' '+normalize(sentence.text)+' ').includes(' '+alias+' ')))
        .map(sentence=>sentence.index);
      if(literal.length)aliasesAvailable++;
      for(const [method,chosen] of Object.entries(rank.selected)){
        const tally=metrics[method]??={rationaleTop1:0,rationaleTop3:0,aliasTop1:0,aliasTop3:0};
        tally.rationaleTop1+=Number(cited.includes(chosen[0]));
        tally.rationaleTop3+=Number(chosen.some(index=>cited.includes(index)));
        tally.aliasTop1+=Number(literal.includes(chosen[0]));
        tally.aliasTop3+=Number(chosen.some(index=>literal.includes(index)));
      }
      times.push(rank.ms);
    }
    times.sort((a,b)=>a-b);
    results.panels[name]={eligible:rankings[name].length,rawEligible:rows.length,answerable,noUsableRationale,
      aliasesAvailable,excludedRoleAlias, p50ms:times[Math.ceil(times.length*.5)-1],
      p95ms:times[Math.ceil(times.length*.95)-1],metrics};
  }
  await writeFile(output,JSON.stringify(results,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(results,null,2));
}
