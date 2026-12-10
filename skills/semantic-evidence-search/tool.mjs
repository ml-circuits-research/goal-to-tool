import {field, result} from '../../tools/default/reasoning-common.mjs';
import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';
import {rankSemanticEvidence} from './index.mjs';

export const semanticEvidenceSearchTool = 'knowledge.rank-semantic-evidence';
export const semanticEvidenceSearchTools = [{
    name: semanticEvidenceSearchTool,
    family: 'knowledge',
    kind: 'read',
    description: 'Rank literal sentence ranges in the currently selected passage for a question.',
    semantics: 'The read returns candidate evidence ranges and retrieval scores. Scores do not establish an answer.',
    inputFields: [field('sourceId', 'string'), field('text', 'string'), field('sop', 'string', false),
        field('limit', 'integer', false)],
    async run(input, {readingSource, semanticEvidenceContext, signal} = {}) {
        const invalid = reason => result({reason}, 'No bounded evidence ranking is available for the selected passage.',
            {status: 'invalid', epistemic: 'summary'});
        const source = selectedReadingSource(readingSource, input?.sourceId);
        if (!source || typeof semanticEvidenceContext !== 'function') return invalid('missing-source-context');
        signal?.throwIfAborted();
        const snapshot = await semanticEvidenceContext(source, {signal});
        signal?.throwIfAborted();
        if (selectedReadingSource(readingSource, source.id) !== source) return invalid('changed-source');
        const ranked = rankSemanticEvidence({source, assertions: snapshot?.assertions, turn: snapshot?.turn,
            priorReceipts: snapshot?.priorReceipts, question: {text: input.text, sop: input.sop}, limit: input.limit});
        if (ranked.status !== 'ranked') return invalid(ranked.reason);
        const evidence = ranked.candidates.filter(candidate => candidate.signal === 'matched')
            .map(({id, start, end, text}) => ({id, start, end, text}));
        return result(ranked, ranked.hasSignal ? 'Ranked candidate evidence in the selected passage.' :
            'No sentence matched a retrieval signal.', {epistemic: 'candidate', evidence});
    }
}];
