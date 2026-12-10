const digit = /^\d{1,128}$/u;
const small = new Map([
    'zero','one','two','three','four','five','six','seven','eight','nine',
    'ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen',
].map((word,value) => [word,value]));
const tens = new Map(['twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety']
    .map((word,index) => [word,(index+2)*10]));
const scales = new Map(['thousand','million','billion','trillion','quadrillion','quintillion']
    .map((word,index) => [word,1000n**BigInt(index+1)]));

export const tokens = text => text.toLowerCase().match(/\d+|\p{L}+(?:-\p{L}+)?|[^\s]/gu) ?? [];

function hyphenated(word) {
    if (!word?.includes('-')) return null;
    const [decade,unit] = word.split('-');
    const one = small.get(unit);
    return tens.has(decade) && one > 0 && one < 10 ? [decade,unit] : null;
}

export function evidenceTokens(text) {
    return tokens(text).flatMap(word => hyphenated(word) ?? [word]);
}

function underHundred(input, start) {
    const token = input[start], compact = hyphenated(token);
    if (compact) return {value:tens.get(compact[0])+small.get(compact[1]),end:start+1};
    if (small.has(token)) return {value:small.get(token),end:start+1};
    if (!tens.has(token)) return null;
    const one = small.get(input[start+1]);
    return one > 0 && one < 10 ? {value:tens.get(token)+one,end:start+2} : {value:tens.get(token),end:start+1};
}

function group(input, start) {
    const head = underHundred(input,start);
    if (!head || head.value < 1 || head.value > 9 || input[head.end] !== 'hundred') return head;
    const and = input[head.end+1] === 'and';
    const tail = underHundred(input,head.end+(and ? 2 : 1));
    if (tail?.value > 0) return {value:100*head.value+tail.value,end:tail.end};
    return {value:100*head.value,end:head.end+1};
}

/** Read one explicit integer, with optional ordered English scale groups. */
export function readInteger(input, start) {
    if (digit.test(input[start])) return {value:input[start],end:start+1};
    let current = group(input,start), total = 0n, previous;
    while (current) {
        const scale = scales.get(input[current.end]);
        if (!scale) return {value:String(total+BigInt(current.value)),end:current.end};
        if (current.value === 0 || previous !== undefined && scale >= previous) return null;
        total += BigInt(current.value)*scale;
        previous = scale;
        const end = current.end+1;
        const and = input[end] === 'and';
        current = group(input,end+(and ? 1 : 0));
        if (!current?.value) return {value:String(total),end};
        if (and) return {value:String(total+BigInt(current.value)),end:current.end};
    }
    return null;
}
