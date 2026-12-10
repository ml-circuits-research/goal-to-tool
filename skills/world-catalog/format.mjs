export const worldCatalogFormat = 'world-catalog-v1';
export const bucketCount = 256;

const encoder = new TextEncoder();

export function normalizeName(value) {
    return typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ') : '';
}

export function bucketPath(kind, key) {
    let hash = 2166136261;
    for (const byte of encoder.encode(key)) hash = Math.imul(hash ^ byte, 16777619);
    return kind + '-' + String((hash >>> 0) % bucketCount).padStart(3, '0') + '.json.gz';
}
