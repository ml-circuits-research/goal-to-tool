import { readZipFiles } from '../../knowledge/zip-files.mjs';
import { loadModel } from './model.mjs';

export async function loadIntuitionZip(input) {
    const files = await readZipFiles(input, { maxBytes: 1024 * 1024, maxFiles: 8 });
    const modelText = files.get('model.sop');
    if (!modelText) throw new TypeError('The model archive must contain model.sop');
    return loadModel(modelText);
}
