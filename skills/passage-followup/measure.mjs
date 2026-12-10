import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseSop} from '../../lib/sop.mjs';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {createReadingSource, evidenceTools, groundPassageQuestion} from '../evidence-qa/index.mjs';
import {createPassageFollowup} from './index.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const demo = resolve(process.argv[2] ?? '../nlu-demo');
const {createLanguage} = await import(pathToFileURL(resolve(demo,'docs/language.mjs')));
const {createNodePipeline} = await import(pathToFileURL(resolve(demo,'scripts/node-pipeline.mjs')));
const extractor = pathToFileURL(resolve(demo,'docs/build/agent/passage-qa.mjs'));
const {openPassageQA} = await import(extractor);
const assets = await readFile(pathToFileURL(resolve(demo,'docs/build/agent/passage-qa-assets.zip')));
const reader = await openPassageQA({assets});
const resources = {readers:new Map()};
const prime = createNodePipeline({resources});
const source = await readFile(process.argv[3] ?? new URL('./holdout.sop',import.meta.url));
const cases = parseSop(source.toString('utf8')).wires;
const rows = [];
const verify = 'knowledge.verify-passage-answer';

function accepted(response, passage) {
    const observation = response?.observation;
    const citation = observation?.value?.citations?.[0];
    if (response?.status !== 'solved' || observation?.tool !== verify || observation.epistemic !== 'observed' ||
        observation.complete !== true || citation?.id !== passage.id || citation?.text !== passage.text ||
        citation?.sourceType !== 'user' || passage.text.slice(citation.start,citation.end) !== observation?.value?.answer ||
        response.result.calls.map(call=>call.handler).join() !==
            ['knowledge.search-passages','knowledge.extract-passage-answer',verify].join()) return null;
    return observation.value.answer;
}

try {
    for (const fixture of cases) {
        const readingSource = createReadingSource();
        let passage = await readingSource.set(fixture.passage);
        const language = await createLanguage('brainvss',resources);
        const context = {readingSource,passageQA:async()=>reader};
        const session = createThinkingSession({definitions:evidenceTools,context});
        const followup = createPassageFollowup({readingSource});
        const turn = fixture.first ? 2 : 1;
        try {
            let firstAnswer;
            if (fixture.first) {
                const initial = await language.read(fixture.first);
                const plan = initial.goals.length === 1 && !initial.error
                    ? groundPassageQuestion(initial.goals[0].sop,{text:fixture.first,syntax:initial.syntax,sourceId:passage.id}) : null;
                if (plan?.status === 'grounded') {
                    const response = await session.submit({requestText:plan.requestText});
                    firstAnswer = accepted(response, passage);
                    followup.observe({turn:1,plan,response,selectionEligible:true});
                }
            }
            if (fixture.change) passage = await readingSource.set(fixture.change);
            const next = await language.read(fixture.text);
            const evidence = {turn,sourceId:passage.id,text:fixture.text,syntax:next.syntax,unread:next.unread};
            const sop = next.goals.length === 1 && !next.error ? next.goals[0].sop : null;
            const ordinary = sop && groundPassageQuestion(sop,evidence);
            let baseline = null;
            if (ordinary?.status === 'grounded')
                baseline = accepted(await createThinkingSession({definitions:evidenceTools,context})
                    .submit({requestText:ordinary.requestText}),passage);
            const plan = sop && followup.ground(sop,evidence);
            let answer = null;
            let rejectedSpan = false;
            if (plan?.status === 'grounded') {
                const actual = await session.submit({requestText:plan.requestText});
                if (followup.validate({turn,plan,response:actual})) answer = actual.observation.value.answer;
                else rejectedSpan = accepted(actual,passage) !== null;
            }
            const grounding = plan?.status ?? 'unmatched';
            // A nonhuman closure question should pass through this person-only
            // skill. An existing answer to that question is not a false positive.
            const outOfScope = /\bit\b/iu.test(fixture.text);
            rows.push({case:fixture.id.$ref,expected:fixture.answer ?? null,baseline,answer,outOfScope,
                gated:grounding === 'unmatched' ? baseline : answer,
                receipt:firstAnswer ?? null, grounding,rejectedSpan});
        } finally {
            await language.close();
        }
    }
} finally {
    for (const nlu of resources.readers.values()) await nlu.close();
    await reader.close();
    await prime.close();
}
function summary(key) {
    return {
        positiveExact:rows.filter(r=>r.expected && r[key] === r.expected).length,
        positiveMissing:rows.filter(r=>r.expected && r[key] === null).length,
        wrongPositiveAnswers:rows.filter(r=>r.expected && r[key] !== null && r[key] !== r.expected).length,
        negativeAbstentions:rows.filter(r=>r.expected === null && !r.outOfScope && r[key] === null).length,
        falseAnswers:rows.filter(r=>r.expected === null && !r.outOfScope && r[key] !== null).length,
        outOfScopeEmissions:rows.filter(r=>r.outOfScope && r[key] !== null).length,
    };
}
console.log(JSON.stringify({cohortSha256:digest(source),extractorSha256:digest(await readFile(extractor)),
    weightsSha256:digest(assets), baseline:summary('baseline'),followup:summary('answer'),gated:summary('gated'),rows},null,2));
