/** Stable binary min-heap. The comparator owns all tie breaking. */
export class PriorityQueue {
    #items = [];
    constructor(compare) { this.compare = compare; }
    get size() { return this.#items.length; }
    peek() { return this.#items[0]; }
    push(value) {
        const items = this.#items;
        let i = items.length;
        items.push(value);
        while (i > 0) {
            const p = (i - 1) >>> 1;
            if (this.compare(items[p], value) <= 0)
                break;
            items[i] = items[p];
            i = p;
        }
        items[i] = value;
    }
    pop() {
        const items = this.#items;
        if (!items.length)
            return undefined;
        const first = items[0], last = items.pop();
        if (!items.length)
            return first;
        let i = 0;
        while (i * 2 + 1 < items.length) {
            let c = i * 2 + 1;
            if (c + 1 < items.length && this.compare(items[c + 1], items[c]) < 0)
                c++;
            if (this.compare(last, items[c]) <= 0)
                break;
            items[i] = items[c];
            i = c;
        }
        items[i] = last;
        return first;
    }
}
