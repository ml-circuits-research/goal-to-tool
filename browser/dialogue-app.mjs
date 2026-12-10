import { createDialogue } from '../lib/dialogue.mjs';
import { loadCatalog } from '../lib/contracts.mjs';
import { serializeNativeFacts } from '../lib/native-facts.mjs';
import { createDialogueFixture } from '../examples/dialogue/adapter.mjs';

const byId = id => document.getElementById(id);
const elements = Object.fromEntries(['preset','load','reset','preset-help','request','context','submit','remember','prepare-correction','status','stats','cnl','answer','question-panel','question','choices','reply','send-reply','original','effective','diagnostics','interpretations','facts','calls','calls-empty','plans','observations','progress','memory','preferences','history','snapshot','snapshot-text'].map(id => [id, byId(id)]));
const oneFile = '@notes semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$notes_content\n@notes_content semantic-goal.attachment concept="text" text="one two three"\n';
const twoFiles = oneFile + '@draft semantic-goal.info concept="file" name="draft" theme="draft.txt" topic=$draft_content\n@draft_content semantic-goal.attachment concept="text" text="four five"\n';
const correction = '@replace semantic-goal.correction concept="replace" theme=$updated\n@updated semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$updated_content\n@updated_content semantic-goal.attachment concept="text" text="now there are four"\n';
const countRequest = '@task semantic-goal.task concept="count-words" agent=assistant theme="notes.txt"\n';
const presets = new Map([
  ['ambiguous', { label: 'Ambiguous reference · choose a document', context: twoFiles, request: '@task semantic-goal.task concept="count-words" agent=assistant theme=$file\n@file semantic-goal.query concept="file" theme=asked\n', help: 'Submit the request. Two documents match the query. The engine proposes a circuit for each and asks you to choose in controlled natural language before calling a tool.' }],
  ['typo', { label: 'Similar name · confirm the interpretation', context: oneFile, request: countRequest.replace('count-words', 'count-wrods'), help: 'Submit the request with count-wrods. The engine suggests count-words, shows the circuit and waits for confirmation. You can reply with “Choose 1.”' }],
  ['correction', { label: 'Context correction · count again', context: oneFile, request: countRequest, help: '1. Submit the request to count 3 words. 2. Prepare the notes.txt correction and add only the context. 3. Submit the same request to count 4 words. The previous turns remain visible.' }],
  ['alias', { label: 'Declared equivalence · apply automatically', context: oneFile + '@mode semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"\n', request: countRequest.replace('count-words', 'word-count'), help: 'The domain declares word-count equivalent to count-words. The auto-equivalent preference applies that substitution automatically. A misspelling still requires confirmation.' }],
  ['lookup', { label: 'External information · search before asking', context: '', request: '@task semantic-goal.task concept="count-words" agent=assistant theme=$file\n@file semantic-goal.query concept="file" name="archive" theme=asked\n', help: 'The archive document is missing from the context. A declared search tool can retrieve it. The engine combines search, word counting and a reply.' }],
  ['value', { label: 'Missing argument · answer in controlled natural language', context: '', request: '@task semantic-goal.task concept="double" agent=assistant\n', help: 'Submit the request without quantity. The engine asks which integer to use. Reply with “Set quantity to 12.” or provide a semantic-goal.answer circuit.' }],
]);
let catalogText, interpretationText, catalog, fixture, session, busy = false;

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}
function detail(title, text, open = false) {
  const result = node('details'); result.open = open;
  result.append(node('summary', title), node('pre', text || '—'));
  return result;
}
function setBusy(value) {
  busy = value;
  for (const name of ['preset','load','reset','submit','remember','prepare-correction','snapshot']) elements[name].disabled = value;
  elements['send-reply'].disabled = value || !session?.pendingQuestion;
  elements.request.disabled = value; elements.context.disabled = value;
  elements.reply.disabled = value;
  for (const button of choiceButtons) button.disabled = value;
}
const choiceButtons = [];
function renderContext() {
  const context = session.context;
  elements.memory.textContent = context.domainContextText || 'Memory contains no facts yet.';
  elements.preferences.textContent = context.contextText || 'No persistent preferences are set.';
  const rows = session.history;
  elements.stats.textContent = `Requests in history ${rows.length} · Calls made ${fixture.calls.length} · Context revision ${session.revision}`;
  elements.history.replaceChildren();
  if (!rows.length) elements.history.append(node('p', 'The conversation has no requests yet.', 'empty'));
  for (const row of rows) {
    const article = node('article', undefined, 'history-turn');
    article.append(node('h3', `Request ${row.order} · ${row.status}`), node('p', `${row.steps} calls · ${row.detail || 'Request details and evidence appear below.'}`, 'hint'));
    article.append(detail('Original request', row.original), detail('Effective request', row.effective));
    if (row.observations.length) article.append(detail('Observations', row.observations.map(observation => '# ' + observation.tool + ' · ' + observation.operation + ' · ' + (observation.accepted ? 'accepted' : 'not accepted') + '\n' + observation.text).join('\n')));
    elements.history.append(article);
  }
  elements.calls.replaceChildren();
  for (const call of fixture.calls) elements.calls.append(node('li', `${call.tool} · operation=${call.operation}`));
  elements['calls-empty'].hidden = fixture.calls.length > 0;
}
function renderQuestion(question) {
  choiceButtons.length = 0;
  elements.choices.replaceChildren();
  elements['question-panel'].hidden = !question;
  elements.question.textContent = question?.cnl ?? '';
  if (!question) { elements['send-reply'].disabled = true; return; }
  for (const choice of question.choices ?? []) {
    const card = node('article', undefined, 'choice');
    const button = node('button', `Choose ${choice.number}.`);
    button.addEventListener('click', () => choose(choice.number, question.id));
    choiceButtons.push(button);
    card.append(button, node('span', choice.equivalent ? 'Declared equivalence' : 'Confirmation required', 'badge'), node('p', choice.cnl), detail('Proposed circuit', choice.circuit));
    elements.choices.append(card);
  }
  elements.reply.placeholder = question.kind === 'value' ? `Set ${question.role} to 12.` : 'Choose 1.';
  elements['send-reply'].disabled = busy;
}
function renderResponse(response) {
  elements.status.textContent = response.status;
  elements.status.dataset.state = response.status;
  elements.cnl.textContent = response.cnlText ?? '';
  const last = session.history.at(-1);
  elements.original.textContent = response.originalRequestText ?? last?.original ?? '';
  elements.effective.textContent = response.effectiveRequestText ?? last?.effective ?? '';
  elements.diagnostics.textContent = response.diagnosticText ?? '';
  elements.interpretations.textContent = response.interpretationText ?? '';
  if (response.result) {
    const result = response.result;
    elements.answer.textContent = (result.facts ?? []).filter(fact => fact.concept === 'count-report').map(fact => fact.text).join('\n');
    elements.facts.textContent = serializeNativeFacts(result.facts ?? [], { catalog });
    elements.plans.textContent = (result.plans ?? []).map((plan, index) => '# Plan ' + (index + 1) + '\n' + plan.text).join('\n');
    elements.observations.textContent = (result.observations ?? []).map(observation => '# ' + observation.tool + '\n' + observation.text).join('\n');
    elements.progress.textContent = result.progressText ?? '';
  }
  renderContext(); renderQuestion(response.question ?? session.pendingQuestion);
}
async function perform(action) {
  if (busy) return;
  setBusy(true);
  try { return await action(); }
  catch (error) { elements.status.textContent = error.message; elements.status.dataset.state = 'error'; return undefined; }
  finally { setBusy(false); }
}
function newSession() {
  fixture = createDialogueFixture(catalog);
  session = createDialogue({ catalogText, interpretationText, invoke: fixture.invoke });
  for (const id of ['cnl','answer','original','effective','diagnostics','interpretations','facts','plans','observations','progress','snapshot-text']) elements[id].textContent = '';
  elements.reply.value = '';
  elements.status.textContent = 'New conversation. The inputs are ready to submit.';
  elements.status.dataset.state = 'ready';
  renderQuestion(null); renderContext();
}
function loadPreset() {
  if (busy) return;
  const preset = presets.get(elements.preset.value);
  if (!preset) return;
  newSession();
  elements.request.value = preset.request;
  elements.context.value = preset.context;
  elements['preset-help'].textContent = preset.help;
}
async function submit() {
  return perform(async () => {
    const response = await session.submit({ requestText: elements.request.value, contextText: elements.context.value });
    if (response.status !== 'needs_reconciliation') elements.context.value = '';
    renderResponse(response);
    return response;
  });
}
async function remember() {
  return perform(async () => {
    const result = session.remember({ contextText: elements.context.value });
    elements.context.value = '';
    renderContext();
    elements.status.textContent = session.pendingQuestion ? 'Context updated. The engine will reevaluate the question when you confirm.' : 'Context updated. You can submit the next request.';
    elements.status.dataset.state = 'ready';
    return result;
  });
}
async function choose(choice, questionId) {
  return perform(async () => {
    const response = await session.reply({ questionId, choice });
    elements.reply.value = '';
    renderResponse(response);
    return response;
  });
}
async function sendReply() {
  return perform(async () => {
    const response = await session.reply({ questionId: session.pendingQuestion?.id, answerText: elements.reply.value });
    renderResponse(response);
    if (response.status !== 'needs_input') elements.reply.value = '';
    return response;
  });
}

elements.load.addEventListener('click', loadPreset);
elements.preset.addEventListener('change', loadPreset);
elements.reset.addEventListener('click', () => {
  if (busy) return;
  newSession(); elements.request.value = ''; elements.context.value = '';
  elements['preset-help'].textContent = 'Start by entering context or a semantic-goal request for the tools in this catalog.';
});
elements.submit.addEventListener('click', submit);
elements.remember.addEventListener('click', remember);
elements['prepare-correction'].addEventListener('click', () => { if (!busy) elements.context.value = correction; });
elements['send-reply'].addEventListener('click', sendReply);
elements.snapshot.addEventListener('click', () => {
  try { elements['snapshot-text'].textContent = session.exportText(); }
  catch (error) { elements.status.textContent = error.message; elements.status.dataset.state = 'error'; }
});

try {
  [catalogText, interpretationText] = await Promise.all(['catalog.sop','interpretation.sop'].map(async name => {
    const result = await fetch(new URL('../examples/dialogue/' + name, import.meta.url));
    if (!result.ok) throw Error('Could not load ' + name + '. Run node scripts/serve.mjs and open /browser/dialogue.html.');
    return result.text();
  }));
  catalog = loadCatalog(catalogText);
  elements.preset.replaceChildren();
  for (const [value, preset] of presets) {
    const option = node('option', preset.label); option.value = value; elements.preset.append(option);
  }
  elements.preset.value = 'ambiguous';
  loadPreset(); setBusy(false);
} catch (error) {
  elements.status.textContent = error.message;
  elements.status.dataset.state = 'error';
}
