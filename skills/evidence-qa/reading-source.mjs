import {sha256} from '../../knowledge/sha256.mjs';

const prefix = 'user-passage:sha256:';
const hashPattern = /^[a-f0-9]{64}$/u;
const sources = new WeakMap();

export const maxReadingSourceLength = 10_000;
export const isReadingSourceId = id => typeof id === 'string' && id.startsWith(prefix) &&
  id.length === prefix.length + 64 && hashPattern.test(id.slice(prefix.length));

export function createReadingSource() {
  let active = null, revision = 0;
  const api = Object.freeze({
    async set(text) {
      if (
        typeof text !== 'string' || !text.trim() ||
        text.length > maxReadingSourceLength || /[\uD800-\uDFFF]/u.test(text)
      )
        throw new TypeError('Supply well-formed passage text of 1 to 10,000 UTF-16 code units.');
      const selected = ++revision;
      active = null;
      const hash = await sha256(text);
      if (selected !== revision) return null;
      active = Object.freeze({
        id: prefix + hash,
        sourceType: 'user',
        source: 'User-supplied passage',
        title: 'Your passage',
        url: '#reading-source',
        text
      });
      return active;
    },
    current() {
      return active;
    },
    get(id) {
      return id === active?.id ? active : null;
    },
    clear() {
      revision++;
      active = null;
    }
  });
  sources.set(api, id => api.get(id));
  return api;
}

export function selectedReadingSource(store, id) {
  return isReadingSourceId(id) ? sources.get(store)?.(id) ?? null : null;
}
