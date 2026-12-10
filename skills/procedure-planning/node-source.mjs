import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {knowledgeRevision, libraryRevision, loadProcedureSources} from './sources.mjs';

const sibling = path => fileURLToPath(new URL('../../../' + path + '/', import.meta.url));
export async function readPinnedProcedureSources({
    worlds = process.env.PROCEDURE_WORLDS ?? sibling('sop-knowledge-worlds'),
    words = process.env.PROCEDURE_WORDS ?? sibling('soplang-words-lib'),
} = {}) {
    const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding:'utf8', maxBuffer:2_000_000});
    // The World implementation and parser are modules imported from this checkout.
    assert.equal(git(words, 'rev-parse', 'HEAD').trim(), libraryRevision);
    assert.equal(git(words, 'diff', '--name-only', 'HEAD', '--', 'src').trim(), '');
    const library = await import(pathToFileURL(resolve(words, 'src/index.mjs')));
    const data = await loadProcedureSources({library, loadText:path =>
        git(worlds, 'show', knowledgeRevision + ':' + path)});
    return {library, ...data};
}
