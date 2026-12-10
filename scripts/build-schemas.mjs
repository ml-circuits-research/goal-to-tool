import {writeFile} from 'node:fs/promises';
import {nativeSchemas} from '../lib/native-facts.mjs';
import {catalogSchemas,schemasText} from '../lib/contracts.mjs';
import {runtimeSchemas} from '../lib/calls.mjs';
import {fixtureSchemas,caseSchemas} from '../lib/simulation.mjs';
import {workspaceFixtureSchemas,workspaceCaseSchemas} from '../lib/workspace-simulation.mjs';
import {runSchemas} from '../lib/reporting.mjs';
import {progressSchemas} from '../lib/progress.mjs';
import {checkpointSchemas} from '../lib/checkpoint.mjs';
import {storeSchemas} from '../knowledge/fact-store.mjs';
import {deploymentFixtureSchemas,deploymentCaseSchemas} from '../lib/deployment-simulation.mjs';
import {knowledgeEventSchemas,knowledgeCaseSchemas} from '../knowledge/knowledge-simulation.mjs';
import {packageSchemas,knowledgeReportSchemas} from '../knowledge/knowledge-package.mjs';
import {knowledgeDemoSchemas} from './knowledge-demo.mjs';
import {bindingSchemas} from '../tools/tool-bindings.mjs';
import {interpretationSchemas,interpretationReportSchemas} from '../lib/interpretation.mjs';
import {dialogueSchemas} from '../lib/dialogue.mjs';
import {diagnosticSchemas} from '../lib/diagnostics.mjs';
import {defaultToolSchemas} from '../tools/default/catalog.mjs';
import {conversationWorkspaceSchemas} from '../tools/default/conversation-workspace.mjs';
import {thinkingSessionSchemas} from '../lib/thinking-session.mjs';
import {feedbackSchemas} from '../lib/intuition-feedback.mjs';
import {modelSchemas,datasetSchemas,collectionSchemas,evaluationSchemas} from '../lib/intuition/index.mjs';
const profiles=[
 ['native','native-domain',nativeSchemas],['tools','tool-contracts',catalogSchemas],['runtime','agent-runtime',runtimeSchemas],
 ['simulation','simulation-fixtures',{...fixtureSchemas,...caseSchemas}],
 ['workspace-simulation','workspace-fixtures',{...workspaceFixtureSchemas,...workspaceCaseSchemas}],
 ['runs','run-report',runSchemas],['progress','agent-progress',progressSchemas],
 ['checkpoint','agent-checkpoint',checkpointSchemas],['store','fact-store-protocol',storeSchemas],
 ['deployment-simulation','deployment-fixtures',{...deploymentFixtureSchemas,...deploymentCaseSchemas}],
 ['knowledge-simulation','knowledge-fixtures',{...knowledgeEventSchemas,...knowledgeCaseSchemas}],
 ['knowledge-package','knowledge-authoring',packageSchemas],['knowledge-reports','knowledge-import-reports',knowledgeReportSchemas],
 ['knowledge-demo','knowledge-demonstration',knowledgeDemoSchemas],
 ['bindings','tool-interface-bindings',bindingSchemas],
 ['interpretation','declared-interpretation',interpretationSchemas],['interpretation-reports','interpretation-evidence',interpretationReportSchemas],
 ['dialogue','conversation-session',dialogueSchemas],['diagnostics','compilation-diagnostics',diagnosticSchemas],
 ['default-tools','default-cognitive-library',defaultToolSchemas],['conversation-workspace','conversation-workspace',conversationWorkspaceSchemas],
 ['thinking-session','retained-thinking-session',thinkingSessionSchemas],['intuition-feedback','verified-feedback-journal',feedbackSchemas],
 ['intuition-model','intuition-neural-model',modelSchemas],['intuition-data','intuition-labelled-problems',datasetSchemas],
 ['intuition-collection','intuition-collection-policy',collectionSchemas],['intuition-evaluation','intuition-evaluation',evaluationSchemas],
];
for(const [file,name,schemas]of profiles){await writeFile(new URL('../schemas/'+file+'.sop',import.meta.url),'# '+name+' profile v8\n'+schemasText(schemas,file.replaceAll('-','_')+'_schema_'));}
console.log('Generated '+profiles.length+' SOP schema profiles.');
