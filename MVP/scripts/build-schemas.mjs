import {writeFile} from 'node:fs/promises';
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
const profiles=[
 ['tools','tool-contracts',catalogSchemas],['runtime','agent-runtime',runtimeSchemas],
 ['simulation','simulation-fixtures',{...fixtureSchemas,...caseSchemas}],
 ['workspace-simulation','workspace-fixtures',{...workspaceFixtureSchemas,...workspaceCaseSchemas}],
 ['runs','run-report',runSchemas],['progress','agent-progress',progressSchemas],
 ['checkpoint','agent-checkpoint',checkpointSchemas],['store','fact-store-protocol',storeSchemas],
 ['deployment-simulation','deployment-fixtures',{...deploymentFixtureSchemas,...deploymentCaseSchemas}],
 ['knowledge-simulation','knowledge-fixtures',{...knowledgeEventSchemas,...knowledgeCaseSchemas}],
];
for(const [file,name,schemas]of profiles){await writeFile(new URL('../schemas/'+file+'.sop',import.meta.url),'# '+name+' profile 3.0.0\n'+schemasText(schemas,file.replaceAll('-','_')+'_schema_'));}
console.log('Generated '+profiles.length+' SOP schema profiles.');
