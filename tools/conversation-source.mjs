import {readFile} from 'node:fs/promises';
import {buildToolCatalog} from './default/catalog.mjs';
import {conversationToolDefinitions} from './conversation-tools.mjs';
import {readPassageRelations} from '../skills/evidence-qa/build-relation-asset.mjs';
import {catalogFactPolicies} from '../skills/catalog-read/sources.mjs';

const parts = {
    consumerText: ['skills/agenda-routing/consumer.sop'],
    catalogReadText: catalogFactPolicies.map(name=>'skills/catalog-read/'+name),
    catalogAttestationText: ['skills/catalog-read/attested-goals.sop'],
    catalogGoalText: ['skills/catalog-read/native-goals.sop'],
    catalogContinuationRoutingText: ['skills/catalog-read/continuation-routing.sop'],
    catalogReferenceGrammarText: ['skills/source-dialogue-grammar/grammar/pronouns.sop','skills/catalog-read/reference-forms.sop'],
    workspaceReadText: ['skills/dialogue/workspace-read.sop'],
    routingText: ['skills/agenda-routing/policy.sop','skills/agenda-routing/consumer-intents.sop',
        'skills/reference-request/routing.sop','skills/schema-vocabulary/routing.sop','catalog/default/intent-providers.sop'],
    passageDialogueText: ['skills/passage-dialogue/knowledge.sop'],
    passageRelationSchemaText: ['skills/evidence-qa/relation-schema.sop'],
    arithmeticText: ['skills/arithmetic/grammar.sop'],
    skillsText: ['catalog/default/skills.sop','knowledge/capability-skills.sop'],
};

export async function loadConversationToolSource() {
    const policy=await Promise.all(Object.entries(parts).map(async ([field,files])=>[field,
        (await Promise.all(files.map(path=>readFile(new URL('../'+path,import.meta.url),'utf8')))).join('\n')]));
    return {...buildToolCatalog(conversationToolDefinitions),...Object.fromEntries(policy),
        passageRelationsText:await readPassageRelations()};
}
