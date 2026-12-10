const encoder = new TextEncoder();
const byteChars = [...Array(256)].map((_,value)=>value);
const printable = byteChars.filter(value=>value>=33 && value<=126 || value>=161 && value<=172 || value>=174 && value<=255);
const symbols = Array(256);
let synthetic = 256;
for (const value of byteChars) symbols[value]=String.fromCharCode(printable.includes(value)?value:synthetic++);
const tokenPattern = /'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu;

export function byteBpe(vocab,merges) {
    const ranking = new Map(merges.split(/\r?\n/u).filter(line=>line && !line.startsWith('#version')).map((line,i)=>[line,i]));
    const cache = new Map();
    return text=>[...text.matchAll(tokenPattern)].flatMap(match=>{
        const content = match[0], start = match.index, offsets = [];
        let cursor = start;
        for (const point of content) {
            const end = cursor+point.length;
            for (const byte of encoder.encode(point)) offsets.push({symbol:symbols[byte],start:cursor,end});
            cursor = end;
        }
        let transitions = cache.get(content);
        if (!transitions) {
            let parts = offsets.map(({symbol})=>({symbol,length:1}));
            while (parts.length>1) {
                let best = Infinity, chosen = '';
                for (let i=0;i<parts.length-1;i++) {
                    const pair = parts[i].symbol+' '+parts[i+1].symbol;
                    const rank = ranking.get(pair);
                    if (rank!==undefined && rank<best) {best=rank; chosen=pair;}
                }
                if (!chosen) break;
                const merged = [];
                for (let i=0;i<parts.length;i++) {
                    const current = parts[i], next = parts[i+1];
                    if (next && current.symbol+' '+next.symbol===chosen) {
                        merged.push({symbol:current.symbol+next.symbol,length:current.length+next.length});
                        i++;
                    } else merged.push(current);
                }
                parts = merged;
            }
            transitions = parts.map(({symbol,length})=>({id:vocab[symbol],length}));
            if (cache.size<4096 && content.length<100) cache.set(content,transitions);
        }
        let cursorByte = 0;
        return transitions.map(({id,length})=>{
            const from = offsets[cursorByte].start, to = offsets[cursorByte+length-1].end;
            cursorByte += length;
            let left = from, right = to;
            while (left<right && /\s/u.test(text[left])) left++;
            while (right>left && /\s/u.test(text[right-1])) right--;
            return {id,start:left,end:right};
        });
    });
}
