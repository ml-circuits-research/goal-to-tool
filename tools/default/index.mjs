/** Application-independent default library. A host registers authority and implementations explicitly. */
import {reasoningTools} from './reasoning.mjs';
import {conversationTools} from './conversation.mjs';
import {semanticTool} from './semantic-tool.mjs';
import {guidanceTools} from './guidance.mjs';
export * from './catalog.mjs';
export {createConversationWorkspace,createConversationToolFixture} from './conversation.mjs';
export const defaultTools=Object.freeze([...reasoningTools,...conversationTools,...guidanceTools].map(semanticTool));
if(defaultTools.length!==100||new Set(defaultTools.map(tool=>tool.name)).size!==100)throw Error('The default catalog must contain exactly 100 distinct tool definitions');
export const defaultToolByName=new Map(defaultTools.map(tool=>[tool.name,tool]));
