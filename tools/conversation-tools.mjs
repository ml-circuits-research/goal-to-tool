import {semanticTool} from './default/semantic-tool.mjs';
import { schemaVocabularyTools } from '../skills/schema-vocabulary/index.mjs';
import { historySelectionTools } from '../skills/history-selection/index.mjs';
import { passageDialogueTools } from '../skills/passage-dialogue/index.mjs';
import { evidenceTools } from '../skills/evidence-qa/index.mjs';
import { lexicalTools } from '../skills/lexicon/index.mjs';
import { claimTools } from '../skills/claims/index.mjs';
import { proofQueryTools } from '../skills/proof-query/index.mjs';
import { worldCatalogTools } from '../skills/world-catalog/index.mjs';
import { worldFactTools } from '../skills/world-facts/index.mjs';
import { factualTools } from '../skills/factual/index.mjs';
import { defaultTools } from './default/index.mjs';
import { knowledgeTools } from './knowledge-tools.mjs';

export const conversationToolDefinitions = Object.freeze([
    ...defaultTools, ...schemaVocabularyTools, ...knowledgeTools, ...proofQueryTools, ...worldFactTools, ...worldCatalogTools, ...factualTools, ...claimTools, ...lexicalTools, ...evidenceTools, ...passageDialogueTools, ...historySelectionTools,
].map(semanticTool));

export { groundDefinition, loadLexiconZip } from '../skills/lexicon/index.mjs';
