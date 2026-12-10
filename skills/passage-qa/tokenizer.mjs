/** Uncased BERT WordPiece tokenization with offsets in the original UTF-16 text. */
export function wordPiece(vocabulary) {
    const vocab = new Map(vocabulary.trimEnd().split('\n').map((token, i) => [token, i]));
    const special = Object.fromEntries(['PAD', 'UNK', 'CLS', 'SEP'].map(key => [key, vocab.get('[' + key + ']')]));
    if (vocab.size !== 30522 || special.PAD !== 0 || special.UNK !== 100 || special.CLS !== 101 || special.SEP !== 102) {
        throw Error('Invalid MiniLM vocabulary');
    }
    function pieces(text) {
        const output = [];
        for (const {0: word, index} of text.matchAll(/\p{Script=Han}|(?:[\p{L}\p{N}\p{M}](?!\p{Script=Han}))+|[^\s\p{Cc}\p{Cf}]/gu)) {
            const normalized = [], offsets = [];
            let start = index;
            for (const char of word) {
                const end = start + char.length;
                const lowered = char.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
                if (!lowered && offsets.length) offsets.at(-1)[1] = end;
                for (const part of lowered) {
                    normalized.push(part);
                    offsets.push([start, end]);
                }
                start = end;
            }
            if (!normalized.length) continue;
            const part = [];
            let at = 0;
            while (at < normalized.length && normalized.length <= 100) {
                let end = normalized.length, id;
                while (end > at) {
                    id = vocab.get((at ? '##' : '') + normalized.slice(at, end).join(''));
                    if (id !== undefined) break;
                    end--;
                }
                if (id === undefined) break;
                part.push({id, start: offsets[at][0], end: offsets[end - 1][1]});
                at = end;
            }
            if (at === normalized.length) output.push(...part);
            else output.push({id: special.UNK, start: index, end: index + word.length});
        }
        return output;
    }
    return {pieces, special};
}
