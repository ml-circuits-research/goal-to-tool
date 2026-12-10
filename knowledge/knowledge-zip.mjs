import { knowledgeLimits, packageRelativePath, parseKnowledgePackage, prepareKnowledgePackage } from './knowledge-package.mjs';
import { readZipFiles } from './zip-files.mjs';
import { sha256 } from './sha256.mjs';
import { readInterchangeSop } from '../lib/sop-interchange.mjs';

const packages = new WeakMap();

export async function loadKnowledgeZip(input, { manifestPath = 'manifest.sop', limits: overrides } = {}) {
    const limits = knowledgeLimits(overrides);
    packageRelativePath(manifestPath);
    const files = await readZipFiles(input, { maxBytes: limits.maxBytes, maxFiles: limits.maxDatasets * 2 + 20 });
    const root = manifestPath.slice(0, manifestPath.lastIndexOf('/') + 1);
    const read = path => {
        const content = files.get(path);
        if (content === undefined) throw new TypeError('ZIP entry is missing: ' + path);
        return content;
    };
    const manifestText = read(manifestPath);
    const manifestSop = readInterchangeSop(manifestText, 'knowledge');
    const manifest = parseKnowledgePackage(manifestSop, { limits });
    const catalogText = read(root + manifest.catalog);
    const datasets = new Map(manifest.datasets.map(dataset => [dataset.path, read(root + dataset.path)]));
    const prepared = prepareKnowledgePackage({
        manifestText: manifestSop, catalogText: readInterchangeSop(catalogText, 'catalog'),
        datasets: new Map(manifest.datasets.map(dataset => [dataset.path, dataset.format === 'sop'
            ? readInterchangeSop(datasets.get(dataset.path), 'knowledge') : datasets.get(dataset.path)])), limits,
    });
    const encode = new TextEncoder();
    const framed = [['manifest', manifestText], [manifest.catalog, catalogText], ...datasets]
        .map(([name, value]) => encode.encode(encode.encode(name).length + ':' + name + ':' + encode.encode(value).length + ':' + value));
    const content = new Uint8Array(framed.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of framed) {
        content.set(part, offset);
        offset += part.length;
    }
    const digest = await sha256(content);
    const result = Object.freeze({ ...prepared, digest });
    packages.set(result, { entries: structuredClone(prepared.entries), policy: manifest.policy, digest });
    return result;
}

function getPackage(packageHandle) {
    const compiled = packages.get(packageHandle);
    if (!compiled) throw new TypeError('Load a knowledge ZIP before importing its assertions');
    return compiled;
}

export async function previewKnowledgeZip(packageHandle, { store } = {}) {
    const { entries, policy, digest } = getPackage(packageHandle);
    return { ...await store.previewImport(structuredClone(entries), { policy }), digest };
}

export async function importKnowledgeZip(packageHandle, { store, expectedSnapshot, expectedDigest } = {}) {
    const { entries, policy, digest } = getPackage(packageHandle);
    if (expectedDigest !== undefined && expectedDigest !== digest) {
        const error = new Error('Package content differs from the reviewed digest');
        error.code = 'stale_package';
        throw error;
    }
    return { ...await store.importEntries(structuredClone(entries), { policy, expectedSnapshot }), digest };
}
