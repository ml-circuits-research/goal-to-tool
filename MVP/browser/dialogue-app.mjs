import { createDialogue } from '../src/dialogue.mjs';
import { loadCatalog } from '../src/contracts.mjs';
import { serializeNativeFacts } from '../src/native-facts.mjs';
import { createDialogueFixture } from '../examples/dialogue/adapter.mjs';

const byId = id => document.getElementById(id);
const elements = Object.fromEntries(['preset','load','reset','preset-help','request','context','submit','remember','prepare-correction','status','stats','cnl','answer','question-panel','question','choices','reply','send-reply','original','effective','diagnostics','interpretations','facts','calls','calls-empty','plans','observations','progress','memory','preferences','history','snapshot','snapshot-text'].map(id => [id, byId(id)]));
const oneFile = '@notes semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$notes_content\n@notes_content semantic-goal.attachment concept="text" text="one two three"\n';
const twoFiles = oneFile + '@draft semantic-goal.info concept="file" name="draft" theme="draft.txt" topic=$draft_content\n@draft_content semantic-goal.attachment concept="text" text="four five"\n';
const correction = '@replace semantic-goal.correction concept="replace" theme=$updated\n@updated semantic-goal.info concept="file" name="notes" theme="notes.txt" topic=$updated_content\n@updated_content semantic-goal.attachment concept="text" text="now there are four"\n';
const countRequest = '@task semantic-goal.task concept="count-words" agent=assistant theme="notes.txt"\n';
const presets = new Map([
  ['ambiguous', { label: 'Referință ambiguă · alege documentul', context: twoFiles, request: '@task semantic-goal.task concept="count-words" agent=assistant theme=$file\n@file semantic-goal.query concept="file" theme=asked\n', help: 'Trimite cererea. Două documente corespund query-ului; motorul propune circuite distincte și cere alegerea în CNL. Niciun tool nu este apelat înainte de alegere.' }],
  ['typo', { label: 'Nume apropiat · confirmă reinterpretarea', context: oneFile, request: countRequest.replace('count-words', 'count-wrods'), help: 'Trimite cererea cu count-wrods. Motorul propune count-words, afișează circuitul și așteaptă confirmarea. Poți răspunde Choose 1.' }],
  ['correction', { label: 'Corecție de context · numără din nou', context: oneFile, request: countRequest, help: '1. Trimite cererea: rezultatul este 3 cuvinte. 2. Pregătește corecția notes.txt și adaugă numai contextul. 3. Trimite aceeași cerere: rezultatul este 4. Istoricul rămâne vizibil.' }],
  ['alias', { label: 'Echivalență declarată · aplicare automată', context: oneFile + '@mode semantic-goal.preference concept="interpretation" property="mode" theme="auto-equivalent"\n', request: countRequest.replace('count-words', 'word-count'), help: 'Autorul domeniului declară word-count echivalent cu count-words. Preferința auto-equivalent permite această schimbare automat; o simplă greșeală de scriere tot cere confirmare.' }],
  ['lookup', { label: 'Informație externă · caută înainte de a întreba', context: '', request: '@task semantic-goal.task concept="count-words" agent=assistant theme=$file\n@file semantic-goal.query concept="file" name="archive" theme=asked\n', help: 'Documentul archive nu este în context. Un tool de căutare declarat îl poate aduce; motorul compune căutarea, numărarea și răspunsul.' }],
  ['value', { label: 'Argument lipsă · răspunde în CNL', context: '', request: '@task semantic-goal.task concept="double" agent=assistant\n', help: 'Trimite cererea fără quantity. Motorul întreabă ce întreg să folosească. Răspunde Set quantity to 12. sau furnizează un circuit semantic-goal.answer.' }],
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
  elements.memory.textContent = context.domainContextText || 'Nu există încă fapte în memorie.';
  elements.preferences.textContent = context.contextText || 'Nu există preferințe persistente explicite.';
  const rows = session.history;
  elements.stats.textContent = `Cereri în istoric: ${rows.length} · Apeluri efective: ${fixture.calls.length} · Revizie context: ${session.revision}`;
  elements.history.replaceChildren();
  if (!rows.length) elements.history.append(node('p', 'Conversația nu are încă cereri.', 'empty'));
  for (const row of rows) {
    const article = node('article', undefined, 'history-turn');
    article.append(node('h3', `Cererea ${row.order} · ${row.status}`), node('p', `${row.steps} apeluri · ${row.detail || 'Datele cererii și dovezile sunt păstrate mai jos.'}`, 'hint'));
    article.append(detail('Cererea originală', row.original), detail('Cererea efectivă', row.effective));
    if (row.observations.length) article.append(detail('Observații', row.observations.map(observation => '# ' + observation.tool + ' · ' + observation.operation + ' · ' + (observation.accepted ? 'accepted' : 'not accepted') + '\n' + observation.text).join('\n')));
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
    card.append(button, node('span', choice.equivalent ? 'Echivalență declarată' : 'Necesită confirmare', 'badge'), node('p', choice.cnl), detail('Circuitul propus', choice.circuit));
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
  elements.status.textContent = 'Conversație nouă. Intrările sunt gata de trimis.';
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
    elements.status.textContent = session.pendingQuestion ? 'Context actualizat. Confirmarea va reevalua întrebarea.' : 'Context actualizat. Poți trimite următoarea cerere.';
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
  elements['preset-help'].textContent = 'Conversație goală. Poți introduce context și cereri semantic-goal pentru toolurile din acest catalog.';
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
    if (!result.ok) throw Error('Nu pot încărca ' + name + '. Pornește node scripts/serve.mjs și deschide /browser/dialogue.html.');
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
