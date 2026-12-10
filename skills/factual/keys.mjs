export function normalizeKey(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 256) return null;
    const key = value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return key || null;
}
