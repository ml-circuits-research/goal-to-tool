import { readZipFiles } from '../knowledge/zip-files.mjs';
import { loadCatalog } from '../lib/contracts.mjs';
import { parseSop } from '../lib/sop.mjs';

const profiles = {
    catalogText: 'tools.sop',
    bindingText: 'bindings.sop',
    interpretationText: 'interpretation.sop',
    knowledgeText: 'knowledge.sop',
    manifestText: 'manifest.sop',
    schemaText: 'schema.sop',
};

export async function loadToolZip(input) {
    const files = await readZipFiles(input, { maxBytes: 16 * 1024 * 1024, maxFiles: 20 });
    const compiled = {};
    for (const [field, name] of Object.entries(profiles)) {
        if (!files.has(name)) throw new TypeError('Missing tool profile ' + name);
        compiled[field] = files.get(name);
        parseSop(compiled[field]);
    }
    loadCatalog(compiled.catalogText);
    return compiled;
}
