import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {sealed} from '../passage-reader-v2/prose.mjs';
import {createReadingSource,evidenceTools,searchTool,extractTool} from './index.mjs';
import {verifyTool} from './ground.mjs';

const [replayPath,legacyPath,readerDir,output] = process.argv.slice(2);
if (!replayPath || !legacyPath || !readerDir || !output)
  throw Error('Use <recorded intent trace> <legacy evidence-qa index.mjs> <shipped reader dir> <report.json>');
const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
const previous = await import(pathToFileURL(resolve(legacyPath)));
const {openPassageQA} = await import(pathToFileURL(resolve(readerDir,'passage-qa.mjs')));
const assets = await readFile(resolve(readerDir,'passage-qa-assets.zip'));
const reader = await openPassageQA({assets});
const replayBytes = await readFile(replayPath);
const replay = JSON.parse(replayBytes);
const alias = 'knowledge.intent.verify-passage-answer';
const cases = replay.results.flatMap(row=>{
  let archive;
  try {archive=JSON.parse(row.pilot.detail);} catch {return [];}
  const source = archive?.attempts?.find(value=>value.tool===searchTool && value.status==='ok');
  const input = source?.input?.$data;
  const passages = source?.value?.$data?.passages;
  return input && Array.isArray(passages) && passages.length ? [{set:'retrieved',input,passages,text:row.text}] : [];
});
for (const passage of sealed) for (const [text] of passage.questions)
  cases.push({set:'selected',text,passage:passage.text,input:{text,sop:'@q semantic-goal.query concept="inspect" theme=asked',
    syntax:'@q syntax.clause form=interrogative modifier="what"'}});
async function execute(module,sample,tool) {
  const source = module.createReadingSource();
  const input = {...sample.input};
  if (sample.passage) input.sourceId = (await source.set(sample.passage)).id;
  const tools = module.evidenceTools;
  const definitions = tool===verifyTool ? tools : [...tools,{...tools.find(entry=>entry.name===verifyTool),name:tool}];
  const session = createThinkingSession({definitions,context:{readingSource:source,
    passageQA:()=>reader,passageSearch:()=>({search:async ()=>({passages:sample.passages,complete:true})})}});
  const result = await session.submitText(cognitiveRequest(tool,input));
  const proposed = result.result.facts.find(item=>item.tool===extractTool)?.value?.$data?.answer;
  return {status:result.status,answer:result.observation?.value?.answer??null,
    proposed:proposed??null,calls:result.result.calls.map(call=>call.tool),summary:result.observation?.summary??result.cnlText};
}
const tally = Object.fromEntries(['retrieved','selected'].map(name=>[name,{count:0,oldVerified:0,newVerified:0,
  differing:0,extractionChanged:0,unexpected:0}]));
const changes = [];
try {
  for (const sample of cases) {
    const tool = sample.set==='retrieved'?alias:verifyTool;
    const before = await execute(previous,sample,tool);
    const after = await execute({evidenceTools,createReadingSource},sample,tool);
    const bucket = tally[sample.set];
    bucket.count++;
    bucket.oldVerified += Number(before.status==='solved');
    bucket.newVerified += Number(after.status==='solved');
    bucket.extractionChanged += Number(before.proposed!==after.proposed);
    if (before.status!==after.status || before.answer!==after.answer) {
      bucket.differing++;
      if (!/requested property|different subject|ambiguous about/u.test(after.summary)) bucket.unexpected++;
      // Keep only output changes, never passages or benchmark annotations.
      changes.push({question:sample.text,before,after});
    }
  }
} finally {await reader.close();}
const rendered = JSON.stringify({reader:sha(assets),replay:sha(replayBytes),tally,changes},null,2)+'\n';
await writeFile(output,rendered);
process.stdout.write(rendered);
