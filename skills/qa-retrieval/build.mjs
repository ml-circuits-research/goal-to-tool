import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {strToU8, zipSync} from 'fflate';
import {datasetLicense, revision, rows, source, sourceSha256, sourceURL} from './provenance.mjs';

const read = path => readFile(new URL(path, import.meta.url));
export function archiveMetadata() {
    return '@train qa.archive source=' + JSON.stringify(source) + ' revision="' + revision +
        '" rows=' + rows + ' license="' + datasetLicense + '" url="' + sourceURL + '" digest="' + sourceSha256 + '"\n';
}
export async function buildQuestionIndex(output = fileURLToPath(new URL('./dist/qa-questions.zip', import.meta.url))) {
    const [packed, notice, roles] = await Promise.all([
        read('./source/NQ-open.train.jsonl.gz'), read('./source/NOTICE.txt'), read('./roles.sop')
    ]);
    const data = gunzipSync(packed);
    if (createHash('sha256').update(data).digest('hex') !== sourceSha256) {
        throw Error('NQ-Open training snapshot digest differs from the pinned source');
    }
    const archive = zipSync({'NQ-open.train.jsonl': data, 'NOTICE.txt': notice, 'roles.sop': roles,
        'metadata.sop': strToU8(archiveMetadata())}, {level: 9, mtime: new Date(2000, 0, 1)});
    await mkdir(dirname(output), {recursive: true});
    await writeFile(output, archive);
    return {rows, bytes: archive.length, sha256: createHash('sha256').update(archive).digest('hex')};
}

if (process.argv[1] === import.meta.filename) console.log(await buildQuestionIndex(process.argv[2]));
