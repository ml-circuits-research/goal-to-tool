import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {result} from '../../tools/default/reasoning-common.mjs';
import {parseSop} from '../../lib/sop.mjs';
import {decodeValueReference} from '../../lib/values.mjs';
import {unboxData} from '../../lib/terms.mjs';
import {evidenceTools,searchTool,extractTool} from '../evidence-qa/index.mjs';
import {verifyTool} from '../evidence-qa/ground.mjs';
import {selectedReadingSource} from '../evidence-qa/reading-source.mjs';

const initial = 'knowledge.extract-selected-passage';
const focused = 'knowledge.focus-selected-passage';
export const selectedVerifier = 'knowledge.verify-selected-passage';
const extractor = evidenceTools.find(tool => tool.name === extractTool);
const verifier = evidenceTools.find(tool => tool.name === verifyTool);
const invalid = summary => result({},summary,{status:'invalid',epistemic:'summary'});

function selectedExtractor(name, method) {
    return {...extractor,name,
        async run(input,context) {
            const selected = selectedReadingSource(context.readingSource,input.sourceId);
            if (!selected || typeof context.passageQA !== 'function') return invalid('No immutable source passage is selected.');
            let definitive = false;
            const observed = await extractor.run(input,{...context,passageQA:async () => {
                const reader = await context.passageQA();
                return {async answer(request,options) {
                    if (typeof reader?.[method] !== 'function') return null;
                    const result = await reader[method](request,options);
                    definitive = result?.status === 'abstained';
                    return result;
                }};
            }});
            if (observed.status === 'not-found' &&
                (!definitive || selectedReadingSource(context.readingSource,input.sourceId) !== selected))
                return invalid('The selected passage or its extraction observation was unavailable.');
            return observed;
        }
    };
}

export const selectedPassageTools = [
    selectedExtractor(initial,'answer'),
    selectedExtractor(focused,'focusAnswer'),
    {...verifier,name:selectedVerifier,dependencies:[
        {tool:searchTool,as:'retrieval'},
        {tool:initial,as:'proposal'},
    ]},
];

/** Preserve the existing supplied-question gate and input. The planner selects its span provider. */
export function selectedPassagePlan(plan, sourceId) {
    if (plan?.status !== 'grounded' || plan.tool !== verifyTool || !sourceId) return plan;
    const {wires} = parseSop(plan.requestText);
    const decoded = decodeValueReference(wires[0].theme,wires);
    const input = decoded.handled && unboxData(decoded.value);
    return input?.sourceId === sourceId ? {...plan,tool:selectedVerifier,requestText:cognitiveRequest(selectedVerifier,input)} : plan;
}
