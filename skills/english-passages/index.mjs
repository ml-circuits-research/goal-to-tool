import {createPassageSearch} from '../passage-search/index.mjs';

const revision = '749c02daef3e3124c440559868183e6495e41ff5';
const hex = /^[a-f0-9]{64}$/u;
const offset = value => Number.isSafeInteger(value) && value >= 0;

function describeRecord({record, manifest}) {
    const [id, , url, , coordinates] = record;
    const {contributorsUrl, exampleId, startToken, endToken, annotatedEndToken, digest, section} = coordinates ?? {};
    const origin = 'https://en.wikipedia.org/w/index.php?title=';
    if (manifest.sourceRevision !== revision || !id.startsWith('nq-train:') || !hex.test(id.slice(9)) ||
        !url.startsWith(origin) || !/&oldid=[0-9]+$/u.test(url) ||
        typeof contributorsUrl !== 'string' || !contributorsUrl.startsWith(origin) || !contributorsUrl.endsWith('&action=history') ||
        typeof exampleId !== 'string' || !/^-?[0-9]+$/u.test(exampleId) || !hex.test(digest) ||
        ![startToken, endToken, annotatedEndToken].every(offset) || startToken >= endToken || endToken > annotatedEndToken ||
        (section !== undefined && (typeof section !== 'string' || section.length > 200))) {
        throw Error('Invalid English Wikipedia passage provenance');
    }
    return {id, articleId: new URL(url).searchParams.get('title'), contributorsUrl,
        exampleId, startToken, endToken, annotatedEndToken, digest, ...(section && {section})};
}

/** Load the optional English Wikipedia passage index using local static shards. */
export function createEnglishPassageSearch({loadShard, cacheShards} = {}) {
    return createPassageSearch({loadShard, cacheShards, describeRecord});
}
