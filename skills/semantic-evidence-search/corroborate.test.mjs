import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createThinkingSession} from '../../lib/thinking-session.mjs';
import {buildToolCatalog} from '../../tools/default/catalog.mjs';
import {installIntentRoles} from '../agenda-routing/catalog.mjs';
import {createReadingSource} from '../evidence-qa/reading-source.mjs';
import {rankSemanticEvidence} from './index.mjs';
import {readCorroboratedEvidence} from './corroborate.mjs';
import {corroborateEvidenceSearchTools, groundWhEvidenceIntent} from './window-tool.mjs';

const sentences = ['The launch was in June.','The report was issued in July.','A copy was displayed in August.'];
const passage = sentences.join(' ');
const assertions = sentences.map(text=>({text,start:passage.indexOf(text),end:passage.indexOf(text)+text.length}));
const question = {text:'When was the report issued?',sop:'@q semantic-goal.query concept="issue" theme="report" time=asked'};
const source = {id:'source:1',text:passage};
const readerFor = select => ({async answer({passages:[view]}) {
    const answer = select(view.text);
    if (!answer) return {status:'abstained'};
    const start = view.text.indexOf(answer);
    return {status:'answered',answer,margin:12,evidence:{passageId:view.id,start,end:start+answer.length,text:answer}};
}});

test('requires the same absolute occurrence in distinct narrow and wide views', async () => {
    const ranking = rankSemanticEvidence({source,question,assertions,limit:1});
    const works = await readCorroboratedEvidence({source,question,ranking,reader:readerFor(()=> 'July')});
    assert.equal(works.status,'proposed');
    assert.equal(passage.slice(works.proposal.start,works.proposal.end),'July');
    const disagreement = await readCorroboratedEvidence({source,question,ranking,reader:readerFor(text=>
        text.startsWith('The launch')?'June':'July')});
    assert.deepEqual(disagreement,{status:'abstained',reason:'no-agreement'});
});

test('distinct corroborated distractors within the native margin trigger abstention', async () => {
    const repeat = 'June. June filler. July. July filler.';
    const ranges = ['June.','June filler.','July.','July filler.'].map(text=>({text,start:repeat.indexOf(text),end:repeat.indexOf(text)+text.length}));
    const selected = {id:'two',text:repeat};
    const ranking = rankSemanticEvidence({source:selected,question,assertions:ranges,limit:3});
    ranking.candidates = [ranking.candidates[0], {...ranges[2], id:selected.id,neighborhood:{start:6,end:repeat.length}}];
    const answer = await readCorroboratedEvidence({source:selected,question,ranking,reader:readerFor(text=>
        text.includes('July')?'July':'June')});
    assert.deepEqual(answer,{status:'abstained',reason:'distractor-conflict'});
});

test('executes the three native reads via an abstract intent with candidate epistemics', async () => {
    const readingSource = createReadingSource();
    const selected = await readingSource.set(passage);
    const definitions = corroborateEvidenceSearchTools;
    const policy = readFileSync(new URL('./window-intent.sop',import.meta.url),'utf8');
    const compiled = installIntentRoles(buildToolCatalog(definitions),policy);
    const context = {readingSource,semanticEvidenceContext:async ()=>({assertions}),
        semanticEvidenceReader:async ()=>readerFor(text=>text.includes('July')?'July':null)};
    const session = createThinkingSession({definitions,compiled,context});
    const request = groundWhEvidenceIntent(question,selected.id);
    const response = await session.submitText(request);
    assert.equal(response.status,'solved',response.result?.detail);
    assert.deepEqual(response.result.calls.map(call=>call.handler),[
        'knowledge.rank-semantic-evidence','knowledge.corroborate-semantic-evidence','knowledge.validate-semantic-evidence-span']);
    assert.equal(response.observation.epistemic,'candidate');
    assert.equal(response.observation.value.proposal.text,'July');
    assert.equal(groundWhEvidenceIntent({...question,sop:'@q semantic-goal.query concept="issue" polarity=asked'},selected.id),null);
});
