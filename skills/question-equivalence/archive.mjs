import {readZipFiles} from '../../knowledge/zip-files.mjs';
import {sha256} from '../../knowledge/sha256.mjs';
import {rows, sourceSha256} from '../qa-retrieval/provenance.mjs';

export async function readRecords(bytes) {
    const files = await readZipFiles(bytes, {maxBytes: 10 * 1024 * 1024, maxFiles: 4});
    const data = files.get('NQ-open.train.jsonl');
    if (!data || await sha256(new TextEncoder().encode(data)) !== sourceSha256) {
        throw Error('Question equivalence expects the pinned Natural Questions Open training archive');
    }
    const records = data.trimEnd().split('\n').map(line => JSON.parse(line));
    if (records.length !== rows) throw Error('Invalid question equivalence archive rows');
    return records;
}
