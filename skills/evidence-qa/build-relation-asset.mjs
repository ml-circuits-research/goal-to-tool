import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const sop = new URL('./relations.sop', import.meta.url);
const generated = new URL('./relation-asset.generated.mjs', import.meta.url);

function render(source) {
    const digest = createHash('sha256').update(source).digest('hex');
    return '// Generated from relations.sop by build-relation-asset.mjs.\n' +
        'export const passageRelationText = ' + JSON.stringify(source) + ';\n' +
        'export const passageRelationSha256 = ' + JSON.stringify(digest) + ';\n';
}

export async function readPassageRelations() {
    const source = await readFile(sop, 'utf8');
    const artifact = await readFile(generated, 'utf8');
    if (artifact !== render(source)) {
        throw Error('Stale passage relation asset. Run node skills/evidence-qa/build-relation-asset.mjs.');
    }
    return source;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    await writeFile(generated, render(await readFile(sop, 'utf8')));
}
