import { claimTools } from '../skills/claims/index.mjs';
import { factualTools } from '../skills/factual/index.mjs';
import { defaultTools } from './default/index.mjs';
import { knowledgeTools } from './knowledge-tools.mjs';

export const conversationToolDefinitions = Object.freeze([
    ...defaultTools, ...knowledgeTools, ...factualTools, ...claimTools,
]);
