import { unzipSync } from 'fflate';
import { packageRelativePath } from './knowledge-package.mjs';

export async function readZipFiles(input, { maxBytes, maxFiles }) {
    if (typeof Blob !== 'undefined' && input instanceof Blob) {
        if (input.size > maxBytes) throw new TypeError('ZIP byte budget exceeded');
        input = await input.arrayBuffer();
    }
    const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
    if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected ZIP bytes or a Blob');
    if (bytes.byteLength > maxBytes) throw new TypeError('ZIP byte budget exceeded');

    const lengths = new Map();
    let expanded = 0;
    const files = unzipSync(bytes, { filter(entry) {
        const directory = entry.name.endsWith('/');
        const path = packageRelativePath(directory ? entry.name.slice(0, -1) : entry.name);
        if (lengths.has(path)) throw new TypeError('Duplicate ZIP entry ' + path);
        lengths.set(path, entry.originalSize);
        if (lengths.size > maxFiles) throw new TypeError('ZIP entry budget exceeded');
        if (directory && entry.originalSize !== 0 || entry.compression === 0 && entry.size !== entry.originalSize)
            throw new TypeError('Invalid ZIP entry length for ' + path);
        expanded += entry.originalSize;
        if (expanded > maxBytes) throw new TypeError('ZIP expansion budget exceeded');
        return !directory;
    } });
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    return new Map(Object.entries(files).map(([name, data]) => {
        if (data.length !== lengths.get(name)) throw new TypeError('Invalid ZIP entry length for ' + name);
        return [name, decoder.decode(data)];
    }));
}
