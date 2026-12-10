import {createExactTitleLookup,passageDigest,passageShardBytes} from './title-index.mjs';
/** Bounded, source-attributed passage retrieval over compact static shards. */
const stops = new Set('a an and are at be been being but by did do does for from had has have how i in is it its of on or s she that the their them they this to was were what when where which who why will with would you your'.split(' '));
const encode = new TextEncoder();
const decode = new TextDecoder();
const tokenize = text => (text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]{2,40}/gu) ?? [])
    .filter(word => !stops.has(word));
const bound = (value, minimum, maximum) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const rankOrder = (a, b) => b.score - a.score || a.row - b.row;

function bucket(term, count) {
    let hash = 2166136261;
    for (const byte of encode.encode(term)) hash = Math.imul(hash ^ byte, 16777619);
    return (hash >>> 0) % count;
}

async function decodeShard(raw) {
    const bytes=await passageShardBytes(raw);
    if (bytes[0] !== 31 || bytes[1] !== 139) return JSON.parse(decode.decode(bytes));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).json();
}

function manifestOf(manifest) {
    if (manifest.format !== 1 || !bound(manifest.articles, 1, 10_000_000) ||
        !bound(manifest.postingsShards, 1, 4096) || !bound(manifest.recordsPerShard, 1, 4096) ||
        !manifest.shards || typeof manifest.shards !== 'object' ||
        ['source', 'snapshot', 'sourceRevision', 'license', 'licenseUrl'].some(key => typeof manifest[key] !== 'string'))
        throw new Error('Invalid passage index manifest');
    return manifest;
}

function decodePostings([count, encoded], articles) {
    if (!bound(count, 1, articles) || typeof encoded !== 'string') throw new Error('Invalid passage postings');
    const bytes = atob(encoded), rows = new Uint32Array(count);
    let packed = 0, delta = 0, shift = 0, index = 0;
    for (let position = 0; position < bytes.length; position++) {
        const byte = bytes.charCodeAt(position);
        delta += (byte & 127) * 2 ** shift;
        if (byte >= 128) {
            shift += 7;
            if (shift > 28) throw new Error('Invalid passage posting delta');
        } else {
            packed += delta;
            if (index === rows.length || packed >= articles * 16 || !delta)
                throw new Error('Invalid passage posting position');
            rows[index++] = packed;
            delta = shift = 0;
        }
    }
    if (shift || index !== rows.length) throw new Error('Invalid passage postings length');
    return rows;
}

function phraseScore(terms, title, text, idf) {
    let score = 0;
    const name = tokenize(title);
    if (name.length && name.every(word => terms.includes(word))) score += 4 + Math.min(name.length, 6) * 2;
    const sequence = tokenize(text).join(' ');
    const nameSequence = name.join(' ');
    for (let index = 1; index < terms.length; index++) {
        const phrase = ' ' + terms[index - 1] + ' ' + terms[index] + ' ';
        const weight = Math.min(idf.get(terms[index - 1]) ?? 1, idf.get(terms[index]) ?? 1);
        if ((' ' + sequence + ' ').includes(phrase)) score += 0.65 * weight;
        if ((' ' + nameSequence + ' ').includes(phrase)) score += 1.5 * weight;
    }
    return score;
}

function simpleWikiRecord({record: [articleId]}) {
    return {id: 'simplewiki:' + articleId + ':lead', articleId,
        contributorsUrl: 'https://simple.wikipedia.org/w/index.php?curid=' + articleId + '&action=history'};
}

/** loadShard receives a relative asset path and returns bytes or a successful Response. */
export function createPassageSearch({ loadShard, loadTitleShard, cacheShards = 48, describeRecord = simpleWikiRecord } = {}) {
    if (typeof loadShard !== 'function' || typeof describeRecord !== 'function' ||
        loadTitleShard!==undefined&&typeof loadTitleShard!=='function' || !bound(cacheShards, 0, 256))
        throw new TypeError('A passage shard loader and bounded cache are required');
    function describe({record,score},manifest){
        const [,title,url,text]=record;
        return {...describeRecord({record,manifest}),title,url,text,...(score!==undefined&&{score}),
            source:manifest.source,snapshot:manifest.snapshot,sourceRevision:manifest.sourceRevision,
            license:manifest.license,licenseUrl:manifest.licenseUrl,adaptation:manifest.adaptation};
    }
    let manifestPromise;
    const cache = new Map();
    function source() {
        return manifestPromise ??= Promise.resolve().then(async () => {
            const bytes=await passageShardBytes(await loadShard('manifest.json.gz'));
            const manifest=manifestOf(await decodeShard(bytes));
            return {manifest,...(loadTitleShard&&{sha256:await passageDigest(bytes)})};
        }).catch(error => {
            manifestPromise = undefined;
            throw error;
        });
    }
    function read(path) {
        if (cache.has(path)) {
            const pending = cache.get(path);
            cache.delete(path);
            cache.set(path, pending);
            return pending;
        }
        const pending = Promise.resolve().then(() => loadShard(path)).then(decodeShard).catch(error => {
            if (cache.get(path) === pending) cache.delete(path);
            throw error;
        });
        if (cacheShards) {
            cache.set(path, pending);
            if (cache.size > cacheShards) cache.delete(cache.keys().next().value);
        }
        return pending;
    }

    async function search(query, { limit = 5, maxShards = 32, maxPostings = 160_000, maxBytes = 8_000_000, signal } = {}) {
        if (typeof query !== 'string' || query.length > 2048 ||
            !bound(limit, 1, 20) || !bound(maxShards, 1, 128) ||
            !bound(maxPostings, 1, 1_000_000) || !bound(maxBytes, 1, 64_000_000))
            throw new TypeError('Invalid passage query or retrieval budget');
        signal?.throwIfAborted();
        const queryTerms = tokenize(query), terms = [...new Set(queryTerms)].slice(0, 12);
        let complete = new Set(queryTerms).size <= 12;
        let examined = 0, bytes = 0;
        const seen = new Map();
        if (!terms.length) return { passages: [], complete, examined, bytes, shards: 0 };
        const {manifest} = await source();
        signal?.throwIfAborted();
        async function get(path) {
            signal?.throwIfAborted();
            if (seen.has(path)) return seen.get(path);
            const size = manifest.shards[path];
            if (!bound(size, 1, 50_000_000)) throw new Error('Missing or invalid passage shard: ' + path);
            if (seen.size >= maxShards || bytes + size > maxBytes) {
                complete = false;
                return null;
            }
            bytes += size;
            const data = read(path);
            seen.set(path, data);
            return data;
        }
        const postingLists = (await Promise.all(terms.map(async term => {
            const name = 'p' + String(bucket(term, manifest.postingsShards)).padStart(3, '0') + '.json.gz';
            const shard = await get(name);
            return { term, rows: shard && Object.hasOwn(shard, term) ? decodePostings(shard[term], manifest.articles) : [] };
        }))).sort((left, right) => left.rows.length - right.rows.length);
        signal?.throwIfAborted();
        const candidates = new Map(), idf = new Map();
        for (const { term, rows } of postingLists) {
            const weight = Math.log1p((manifest.articles - rows.length + 0.5) / (rows.length + 0.5));
            idf.set(term, weight);
            for (const packed of rows) {
                if (examined >= maxPostings) { complete = false; break; }
                examined++;
                const row = Math.floor(packed / 16), evidence = packed % 16;
                const candidate = candidates.get(row) ?? { row, score: 0, hits: 0 };
                candidate.hits++;
                candidate.score += weight * ((evidence >= 8 ? 2.4 : 0) + Math.log1p(evidence % 8));
                candidates.set(row, candidate);
            }
        }
        if (candidates.size === 0) return { passages: [], complete, examined, bytes, shards: seen.size };
        for (const candidate of candidates.values()) candidate.score *= (candidate.hits / terms.length) ** 0.85;
        const shortlist = [...candidates.values()].sort(rankOrder).slice(0, Math.min(48, limit * 3));
        const rows = await Promise.all(shortlist.map(async candidate => {
            const shard = Math.floor(candidate.row / manifest.recordsPerShard);
            const values = await get('r' + String(shard).padStart(4, '0') + '.json.gz');
            if (!values) return null;
            const record = values[candidate.row % manifest.recordsPerShard];
            const [, title, url, text] = record;
            return { ...candidate, record, title, url, text,
                score: candidate.score + phraseScore(queryTerms.slice(0, 12), title, text, idf) };
        }));
        signal?.throwIfAborted();
        const passages = rows.filter(Boolean).sort(rankOrder).slice(0,limit).map(row=>describe(row,manifest));
        return { passages, complete, examined, bytes, shards: seen.size };
    }
    return { search,...(loadTitleShard&&{findTitle:createExactTitleLookup({loadTitleShard,loadShard,source,decodeShard,describe,cacheShards})}) };
}
