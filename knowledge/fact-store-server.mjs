/** Local HTTP adapter for the persistent fact repository; request and response bodies are SOP. */
import { createServer } from 'node:http';
import { encodeStorePacket, decodeStorePacket } from './fact-store.mjs';
export async function listenFactStore({ store, port = 0, hostname = '127.0.0.1', maxBytes = 8 * 1024 * 1024 }) {
    const server = createServer(async (request, response) => {
        let operation = request.url?.slice(1) ?? 'unknown';
        try {
            if (request.method !== 'POST' || !['query', 'import', 'info'].includes(operation))
                throw new TypeError('Unknown fact-store operation');
            let size = 0;
            const chunks = [];
            for await (const chunk of request) {
                size += chunk.length;
                if (size > maxBytes)
                    throw new TypeError('Fact-store request exceeds its byte budget');
                chunks.push(chunk);
            }
            const packet = decodeStorePacket(Buffer.concat(chunks).toString('utf8'), { operation, status: 'request' }), body = packet.payload;
            const result = operation === 'query' ? await store.query(body.pattern, body.options) : operation === 'import' ? await store.importSop(body.text, body.options) : await store.info();
            response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end(encodeStorePacket(operation, result, 'ok'));
        }
        catch (error) {
            response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end(encodeStorePacket(operation, { message: error.message, code: error.code ?? 'invalid_store_request' }, 'error'));
        }
    });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, hostname, resolve); });
    const address = server.address();
    return { url: 'http://' + hostname + ':' + address.port, server, close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())) };
}
