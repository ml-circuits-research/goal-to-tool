import { matchRecord } from '../lib/terms.mjs';
import { field, result } from './default/reasoning-common.mjs';

const inputFields = [
    field('family', 'string', false),
    field('name', 'string', false),
    field('limit', 'integer', false),
    field('cursor', 'string', false),
    field('snapshot', 'string', false),
];

async function listCapabilities(input, { knowledgeStore, signal }) {
    const { family, name, limit = 128, cursor = null, snapshot = null } = input;
    const invalid = summary => result({}, summary, { status: 'invalid', epistemic: 'summary' });
    if (!knowledgeStore?.query) return invalid('A capability knowledge store must be registered by the host.');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 128 ||
        [family, name, cursor, snapshot].some(value => value != null && (typeof value !== 'string' || !value.trim() || value.length > 512)))
        return invalid('Provide exact names, a page size from 1 to 128, and the returned snapshot and cursor for continuation.');
    if ((cursor === null) !== (snapshot === null)) return invalid('A continuation needs both its snapshot and cursor.');
    const pattern = { concept: 'cognitive-capability', ...(family === undefined ? {} : { family }), ...(name === undefined ? {} : { name }) };
    const page = await knowledgeStore.query(pattern, { limit, maxExamined: 512, cursor, snapshot, signal });
    if (!Array.isArray(page.records) || page.records.length > limit || typeof page.snapshot !== 'string' || !page.snapshot ||
        typeof page.complete !== 'boolean' || (page.complete ? page.nextCursor !== null : typeof page.nextCursor !== 'string' ||
            !page.nextCursor || page.nextCursor === cursor) || (snapshot !== null && page.snapshot !== snapshot) ||
        page.records.some(row => typeof row.source !== 'string' || !row.source || !matchRecord(pattern, row.fact, new Map())))
        return invalid('The capability store returned an invalid page.');
    const records = page.records.map(({ id, fact, source, observedAt }) => ({ ...fact, id, source, observedAt: observedAt ?? null }));
    const summary = 'Retrieved ' + records.length + ' registered capabilities.'
        + (page.complete ? '' : ' More matching records may be available.');
    return result({ records, snapshot: page.snapshot, cursor: page.nextCursor }, summary, {
        status: page.complete ? 'ok' : 'partial', epistemic: 'observed',
        evidence: records.map(({ id, source, observedAt }) => ({ id, source, observedAt })),
    });
}

export const knowledgeTools = Object.freeze([{
    name: 'knowledge.list-capabilities', family: 'knowledge', kind: 'read', inputFields,
    description: 'List capabilities from the registered knowledge store, with exact name or family filters.',
    semantics: 'Return one snapshot-bound page of capability declarations with source evidence.',
    limits: 'At most 128 returned capabilities and 512 candidate facts examined per page.',
    sample: { input: {} },
    run: listCapabilities,
}]);
