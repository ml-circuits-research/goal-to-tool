import {defaultTools,defaultToolByName,cognitiveRequest} from '../src/default-tools/index.mjs';
import {createThinkingSession} from '../src/thinking-session.mjs';
import {loadModel} from '../src/intuition/index.mjs';
import {createValueWriter,emitSemantic} from '../src/values.mjs';
const $=id=>document.getElementById(id);
const text=async path=>{const response=await fetch(new URL(path,import.meta.url));if(!response.ok)throw Error('Cannot load '+path);return response.text();};
const [catalogText,bindingText,interpretationText,knowledgeText,modelText]=await Promise.all(['../catalog/default/tools.sop','../catalog/default/bindings.sop','../catalog/default/interpretation.sop','../catalog/default/knowledge.sop','../models/intuition-relevance/intuition-relevance-v1.sop'].map(text));
const compiled={catalogText,bindingText,interpretationText,knowledgeText},intuitionModel=loadModel(modelText);
let session,working=false;
const operationButtons=['submit','send-reply','continue','resume','reset','example','snapshot','restore'];
function controls(){for(const id of operationButtons)$(id).disabled=working;const waiting=Boolean(session.dialogue.pendingQuestion),suspended=Boolean(session.dialogue.suspendedExecution);$('continue').disabled=working||waiting||suspended||!(session.activeJob?.status==='progress'&&session.activeJob.continuationAvailable!==false);$('resume').disabled=working||!suspended;}
function observedText(value){if(value===undefined)return '';const writer=createValueWriter('display');return emitSemantic([{id:{$ref:'answer'},type:'semantic-goal.answer',concept:'answer',theme:writer.lower('theme',value)},...writer.wires]);}
function fresh(snapshotText){session=createThinkingSession({sessionId:'browser_thinking',compiled,intuitionModel,...(snapshotText?{snapshotText}:{facts:[{id:'f1',concept:'temperature',identity:'room',value:{celsius:20},source:'user'}],questions:[{id:'q1',text:'Which destination should I use?',datatype:'string',options:['north','south']} ]})});}
function prepare(){const tool=defaultToolByName.get($('tool').value);const input=structuredClone(tool.sample.input);if(Object.hasOwn(input,'expectedRevision'))input.expectedRevision=session.workspace.revision;$('request').value=cognitiveRequest(tool.name,input);}
function render(response){
 $('status').textContent=response.status+(Number.isFinite(response.elapsedMs)?' · '+response.elapsedMs.toFixed(1)+' ms':'');$('answer').textContent=response.cnlText??'';
 $('original').textContent=response.originalRequestText??'';$('effective').textContent=response.effectiveRequestText??'';$('evidence').textContent=response.sliceText??response.result?.progressText??'';
 $('observed').textContent=observedText(response.observation?.value);const question=response.question??session.dialogue.pendingQuestion;$('question').textContent=question?question.cnl+'\n'+(question.circuit??''):'';
 $('calls').replaceChildren();for(const call of response.newCalls??response.result?.calls??[]){const item=document.createElement('li');item.textContent=call.tool+' · '+call.operation;$('calls').append(item);}
 $('history').replaceChildren();for(const turn of session.history){const item=document.createElement('li');item.textContent='Turn '+turn.order+' · '+turn.status;$('history').append(item);}
 controls();
}
async function operate(fn){if(working)return {status:'busy',cnlText:'A turn is already running.'};working=true;controls();try{const response=await fn();render(response);return response;}catch(error){const response={status:'error',cnlText:error.message};render(response);return response;}finally{working=false;controls();}}
for(const tool of defaultTools){const option=document.createElement('option');option.value=tool.name;option.textContent=tool.name+' — '+tool.family;$('tool').append(option);}
$('tool').value='answer.progress-cnl';fresh();prepare();
$('model').textContent='Relevance model: '+intuitionModel.id+' (experimental neural model; compare validation results in the documentation).';
$('status').textContent='Ready · 100 tools';$('submit').disabled=false;$('send-reply').disabled=false;
$('example').addEventListener('click',()=>{if(!working)prepare();});
$('submit').addEventListener('click',()=>operate(()=>session.submitText($('request').value)));
$('send-reply').addEventListener('click',()=>operate(()=>session.submitText($('reply').value)));
$('continue').addEventListener('click',()=>operate(()=>session.submitText('Continue.')));
$('resume').addEventListener('click',()=>operate(()=>session.submitText('Resume.')));
$('reset').addEventListener('click',()=>{if(working)return;fresh();prepare();render({status:'ready',cnlText:'A new conversation is ready.'});});
$('snapshot').addEventListener('click',()=>{if(working)return;$('snapshot-text').value=session.exportText();return $('snapshot-text').value;});
$('restore').addEventListener('click',()=>{if(working)return false;try{fresh($('snapshot-text').value);render({status:'restored',cnlText:'Restored '+session.history.length+' turns and '+session.jobs.length+' retained tasks.'});return true;}catch(error){$('status').textContent='Restore failed';$('answer').textContent=error.message;return false;}});

controls();
