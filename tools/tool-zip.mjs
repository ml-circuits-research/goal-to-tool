import { readZipFiles } from '../knowledge/zip-files.mjs';
import { loadCatalog } from '../lib/contracts.mjs';
import { parseSop } from '../lib/sop.mjs';
import { readInterchangeSop } from '../lib/sop-interchange.mjs';

const profiles = {
    catalogText: 'tools.sop',
    bindingText: 'bindings.sop',
    interpretationText: 'interpretation.sop',
    knowledgeText: 'knowledge.sop',
    manifestText: 'manifest.sop',
    schemaText: 'schema.sop',
};

export const conversationSopFiles = Object.freeze([
        ['skillsText', 'skills.sop'],
        ['arithmeticText', 'arithmetic.sop'],
        ['passageDialogueText', 'passage-dialogue.sop'],
        ['passageRelationsText', 'passage-relations.sop'],
        ['passageRelationSchemaText', 'passage-relation-schema.sop'],
        ['routingText', 'routing.sop'],
        ['consumerText', 'consumer.sop'],
        ['workspaceReadText', 'workspace-read.sop'],
        ['catalogReadText', 'catalog-read.sop'],
        ['catalogAttestationText', 'catalog-attested-goals.sop'],
        ['catalogGoalText', 'catalog-native-goals.sop'],
        ['catalogContinuationRoutingText', 'catalog-continuation-routing.sop'],
        ['catalogReferenceGrammarText', 'catalog-reference-grammar.sop'],
    ]);

export async function loadToolZip(input) {
    const files = await readZipFiles(input, { maxBytes: 16 * 1024 * 1024, maxFiles: 20 });
    const compiled = {};
    for (const [field, name] of Object.entries(profiles)) {
        if (!files.has(name)) throw new TypeError('Missing tool profile ' + name);
        compiled[field] = files.get(name);
        parseSop(compiled[field]);
    }
    for (const [field, name] of conversationSopFiles){
        if (!files.has(name)) continue;
        compiled[field] = files.get(name);
        parseSop(compiled[field]);
    }
    compiled.catalogText = readInterchangeSop(compiled.catalogText, 'catalog');
    compiled.knowledgeText = readInterchangeSop(compiled.knowledgeText, 'knowledge');
    loadCatalog(compiled.catalogText);
    return compiled;
}
