import { parseSop } from '../../src/sop.mjs';
import { isNativeObservation, parseNativeObservation } from '../../src/native-facts.mjs';
import { parseObservation } from '../../src/observations.mjs';

/** A read-only source over archived dialogue turns. The host injects a getter,
 * not a mutable conversation object. Each lookup receives a fresh snapshot.
 * Count lookup means the last accepted matching observation in the named past turn.
 */
export function createHistoryReaders(getHistory, { catalog }) {
  if (typeof getHistory !== 'function') throw Error('History source must be a read-only getter');
  function pastTurn(turn) {
    if (!Number.isSafeInteger(turn) || turn < 1) throw Error('Historical turn must be a positive integer');
    return getHistory().find(row => row.order === turn && row.status !== 'running');
  }
  return {
    lookupCount(turn, concept, path) {
      const row = pastTurn(turn);
      if (!row) return { status: 'not-found' };
      if (!['word-count', 'count-report'].includes(concept)) throw Error('This source reads declared count facts');
      for (const entry of [...row.observations].reverse()) {
        // Rejected raw messages remain inspectable in the archive but are not evidence.
        if (entry.accepted !== true) continue;
        const options = { catalog, operation: entry.operation, tool: entry.tool };
        const observation = isNativeObservation(entry.text) ? parseNativeObservation(entry.text, options) : parseObservation(entry.text, options);
        const fact = [...observation.facts].reverse().find(fact => fact.concept === concept && fact.path === path);
        if (fact && Number.isSafeInteger(fact.total)) return { status: 'found', total: fact.total, operation: entry.operation };
      }
      return { status: 'not-found' };
    },
    lookupRequest(turn) {
      const row = pastTurn(turn);
      if (!row) return { status: 'not-found' };
      const original = parseSop(row.original).wires[0], effective = parseSop(row.effective).wires[0];
      if (!original || !effective || typeof original.concept !== 'string' || typeof effective.concept !== 'string') return { status: 'not-found' };
      return { status: 'found', original: row.original, effective: row.effective, requested: original.concept, executed: effective.concept, turnStatus: row.status };
    },
  };
}
export function renderCount(turn, concept, path, total) {
  return `The accepted ${concept} in turn ${turn} recorded ${total} words for ${path}.`;
}
export function renderRequest(turn, requested, executed, status) {
  return `In turn ${turn}, the user requested ${requested}. The effective task was ${executed}. The turn ended with status ${status}.`;
}
