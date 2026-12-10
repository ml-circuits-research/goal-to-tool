/** Copy-on-write index layers. A parent is sealed before a child is created. */
export class OverlayMap {
    constructor(parent) { this.parent = parent; this.local = new Map(); this.removed = new Set(); this.size = parent.size; }
    has(key) { return this.local.has(key) || !this.removed.has(key) && this.parent.has(key); }
    get(key) { return this.local.has(key) ? this.local.get(key) : this.removed.has(key) ? undefined : this.parent.get(key); }
    set(key, value) { if (!this.has(key))
        this.size++; this.removed.delete(key); this.local.set(key, value); return this; }
    delete(key) { if (!this.has(key))
        return false; this.size--; this.local.delete(key); if (this.parent.has(key))
        this.removed.add(key); return true; }
    *entries() { for (const [key, value] of this.parent)
        if (!this.removed.has(key) && !this.local.has(key))
            yield [key, value]; yield* this.local; }
    *keys() { for (const [key] of this)
        yield key; }
    *values() { for (const [, value] of this)
        yield value; }
    [Symbol.iterator]() { return this.entries(); }
}
export class OverlaySet {
    constructor(parent) { this.parent = parent; this.added = new Set(); this.removed = new Set(); this.size = parent.size; }
    has(key) { return this.added.has(key) || !this.removed.has(key) && this.parent.has(key); }
    add(key) { if (!this.has(key)) {
        this.size++;
        if (this.removed.has(key))
            this.removed.delete(key);
        else
            this.added.add(key);
    } return this; }
    delete(key) { if (!this.has(key))
        return false; this.size--; if (!this.added.delete(key))
        this.removed.add(key); return true; }
    *values() { for (const key of this.parent)
        if (!this.removed.has(key))
            yield key; yield* this.added; }
    [Symbol.iterator]() { return this.values(); }
}
