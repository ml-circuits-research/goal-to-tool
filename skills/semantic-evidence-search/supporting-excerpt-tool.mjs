import {checkSemanticGoal} from '../../lib/semantic-goal.mjs';
import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';
import {semanticEvidenceSearchTool,semanticEvidenceSearchTools} from './tool.mjs';
import {propose} from './supporting-excerpt.mjs';

export const supportingExcerptTool='knowledge.verify-supporting-source-excerpt';
const supportingExcerptIntent='read-supporting-source-excerpt';
const fields=[field('sourceId','string'),field('text','string'),field('sop','string'),field('limit','integer')];
const checked=sop=>typeof sop==='string'&&sop.length<=8192&&checkSemanticGoal(sop).ok;
const stop=(reason,status='invalid')=>result({reason},'No supporting excerpt passed the selection checks.',
    {status,epistemic:'summary'});

export function groundSupportingExcerpt({text,sop}={},sourceId) {
    if(typeof sourceId!=='string'||!sourceId||typeof text!=='string'||!text.trim()||text.length>1000||!checked(sop))
        return null;
    return cognitiveRequest(supportingExcerptIntent,{sourceId,text,sop,limit:2});
}

export const supportingExcerptTools=[
    ...semanticEvidenceSearchTools,
    {
        name:supportingExcerptTool,
        kind:'read',
        family:'knowledge',
        inputFields:fields,
        description:'Check a ranked quotation against the original selected passage and shared semantic anchors.',
        semantics:'A checked literal quote is candidate context. It does not establish an answer.',
        dependencies:[{tool:semanticEvidenceSearchTool,as:'ranking'}],
        async run(input,{readingSource,semanticEvidenceContext,evidence,signal}={}) {
            const source=selectedReadingSource(readingSource,input?.sourceId);
            if (!source || input.limit!==2 || !checked(input.sop) || typeof semanticEvidenceContext!=='function')
                return stop('missing-source-or-goal');
            signal?.throwIfAborted();
            const snapshot=await semanticEvidenceContext(source,{signal});
            signal?.throwIfAborted();
            if (selectedReadingSource(readingSource,source.id)!==source) return stop('changed-source');
            const ranking=evidence?.ranking;
            if (!Array.isArray(snapshot?.assertions)||ranking?.status!=='ranked'||
                !Array.isArray(ranking.candidates)||ranking.candidates.length>2||
                ranking.candidates.some(candidate=>candidate.id!==source.id))
                return stop('unavailable-ranked-sentences');
            const assertions=snapshot.assertions.map(row=>({...row,goals:row.goals??[]}));
            const candidate=propose(source,assertions,input.sop,ranking);
            if (!candidate) return stop('supporting-excerpt-gate','not-found');
            const {sourceId,start,end,excerpt,anchors}=candidate;
            const citation={id:sourceId,title:source.title,url:source.url,source:source.source,
                sourceType:source.sourceType,text:source.text,start,end,quote:excerpt,epistemic:'candidate'};
            return result({disposition:'supporting-excerpt',sourceId,start,end,excerpt,anchors,citations:[citation]},
                'The passage says, “'+excerpt+'”',{epistemic:'candidate',evidence:[citation]});
        }
    }
];
