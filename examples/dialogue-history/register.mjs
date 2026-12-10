import { loadCatalog } from '../../lib/contracts.mjs';
import { createBoundInvoker } from '../../tools/tool-bindings.mjs';
import { createDialogue } from '../../lib/dialogue.mjs';
import { makeNativeObservation } from '../../lib/native-facts.mjs';
import { createDialogueFixture } from '../dialogue/adapter.mjs';
import { createHistoryReaders, renderCount, renderRequest } from './history-tools.mjs';

export function createHistoryExample({ catalogText, interpretationText, bindingText, sessionId, contextText = '', corruptFirstCount = false }) {
  const catalog = loadCatalog(catalogText), documents = createDialogueFixture(catalog);
  let session, corrupted = false;
  const readers = createHistoryReaders(() => session.history, { catalog });
  const bound = createBoundInvoker({ catalog, bindingText, adapters: { documents: documents.invoke }, functions: { ...readers, renderCount, renderRequest } });
  const calls = [];
  const invoke = async call => {
    calls.push({ tool: call.tool.name, operation: call.operation });
    const result = await bound(call);
    // Fault case: corrupt the transport AFTER binder validation. The executive
    // archives this actual rejected observation with accepted=false.
    if (corruptFirstCount && !corrupted && call.tool.name === 'words.count') {
      corrupted = true;
      return makeNativeObservation({ operation: call.operation, tool: call.tool.name, outcome: 'ok', facts: [{ concept: 'word-count', path: 'wrong.txt', total: 99 }], catalog });
    }
    return result;
  };
  Object.defineProperties(invoke, { availability: { value: bound.availability }, catalogSource: { value: bound.catalogSource } });
  session = createDialogue({ catalogText, interpretationText, invoke, sessionId, contextText });
  return { session, documents, calls, catalog };
}
