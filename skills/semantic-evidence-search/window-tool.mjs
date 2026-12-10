import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field, result} from '../../tools/default/reasoning-common.mjs';
import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';
import {checkCorroboratedSpan, isWhEvidenceQuestion, readCorroboratedEvidence} from './corroborate.mjs';
import {semanticEvidenceSearchTool, semanticEvidenceSearchTools} from './tool.mjs';

export const corroborateEvidenceTool = 'knowledge.corroborate-semantic-evidence';
export const validateEvidenceSpanTool = 'knowledge.validate-semantic-evidence-span';
export const whEvidenceIntent = 'read-corroborated-source-span';
const inputFields = [field('sourceId','string'), field('text','string'), field('sop','string'),
    field('limit','integer',false)];
const stop = (reason, status = 'invalid') => result({reason}, 'No corroborated source span was available.',
    {status, epistemic:'summary'});

export function groundWhEvidenceIntent(reading, sourceId) {
    const question = {text:reading?.text,sop:reading?.sop};
    return typeof sourceId === 'string' && sourceId && isWhEvidenceQuestion(question)
        ? cognitiveRequest(whEvidenceIntent,{sourceId,...question,limit:3})
        : null;
}

export const corroborateEvidenceSearchTools = [
    ...semanticEvidenceSearchTools,
    {
        name: corroborateEvidenceTool,
        family:'knowledge',
        kind:'read',
        inputFields,
        description:'Test ranked sentence ranges against their surrounding source using the existing reader.',
        semantics:'Literal matching spans from both views are candidate evidence.',
        dependencies:[{tool:semanticEvidenceSearchTool,as:'ranking'}],
        async run(input,{readingSource,semanticEvidenceReader,evidence,signal} = {}) {
            const source = selectedReadingSource(readingSource,input.sourceId);
            const question = {text:input.text,sop:input.sop};
            if (!source || !isWhEvidenceQuestion(question) || typeof semanticEvidenceReader !== 'function') {
                return stop('missing-source-question-or-reader');
            }
            signal?.throwIfAborted();
            const reader = await semanticEvidenceReader({signal});
            if (selectedReadingSource(readingSource,source.id) !== source) return stop('changed-source');
            const observed = await readCorroboratedEvidence({source,question,ranking:evidence?.ranking,reader,signal});
            if (selectedReadingSource(readingSource,source.id) !== source) return stop('changed-source');
            if (observed.status !== 'proposed') return stop(observed.reason, observed.status === 'abstained' ? 'not-found' : 'invalid');
            return result(observed, 'The sentence and its neighborhood yielded the same candidate span.',
                {epistemic:'candidate'});
        },
    },
    {
        name:validateEvidenceSpanTool,
        family:'knowledge',
        kind:'read',
        inputFields,
        description:'Check literal offsets of a corroborated span against the same selected source.',
        semantics:'Checks same-source provenance and two-view agreement. The span remains candidate evidence.',
        dependencies:[{tool:corroborateEvidenceTool,as:'corroboration'}],
        run(input,{readingSource,evidence} = {}) {
            const source = selectedReadingSource(readingSource,input.sourceId);
            const proposal = evidence?.corroboration?.proposal;
            if (!isWhEvidenceQuestion({text:input.text,sop:input.sop}) || !checkCorroboratedSpan(source,proposal)) {
                return stop('unverified-span-provenance');
            }
            const {id,start,end,text} = proposal;
            const literal = {id,start,end,text,title:source.title,url:source.url,source:source.source};
            return result({proposal,provenance:'same-source-window-agreement'},
                'Checked candidate span against the selected passage.',{epistemic:'candidate',evidence:[literal]});
        },
    },
];
