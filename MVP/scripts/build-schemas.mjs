import {writeFile} from 'node:fs/promises';
import {nativeSchemas} from '../src/native-facts.mjs';
import {catalogSchemas,schemasText} from '../src/contracts.mjs';
import {runtimeSchemas} from '../src/calls.mjs';
import {fixtureSchemas,caseSchemas} from '../src/simulation.mjs';
import {workspaceFixtureSchemas,workspaceCaseSchemas} from '../src/workspace-simulation.mjs';
import {runSchemas} from '../src/reporting.mjs';
import {progressSchemas} from '../src/progress.mjs';
import {checkpointSchemas} from '../src/checkpoint.mjs';
import {storeSchemas} from '../src/fact-store.mjs';
import {deploymentFixtureSchemas,deploymentCaseSchemas} from '../src/deployment-simulation.mjs';
import {knowledgeEventSchemas,knowledgeCaseSchemas} from '../src/knowledge-simulation.mjs';
import {packageSchemas,knowledgeReportSchemas} from '../src/knowledge-package.mjs';
import {knowledgeDemoSchemas} from './knowledge-demo.mjs';
import {bindingSchemas} from '../src/tool-bindings.mjs';
import {interpretationSchemas,interpretationReportSchemas} from '../src/interpretation.mjs';
import {dialogueSchemas} from '../src/dialogue.mjs';
import {diagnosticSchemas} from '../src/diagnostics.mjs';
import {defaultToolSchemas} from '../src/default-tools/catalog.mjs';
import {conversationWorkspaceSchemas} from '../src/default-tools/conversation-workspace.mjs';
import {thinkingSessionSchemas} from '../src/thinking-session.mjs';
import {feedbackSchemas} from '../src/intuition-feedback.mjs';
import {modelSchemas,datasetSchemas,collectionSchemas,evaluationSchemas} from '../src/intuition/index.mjs';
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
