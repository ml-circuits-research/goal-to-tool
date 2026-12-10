import {makeNativeObservation} from '../../lib/native-facts.mjs';

/** Deterministic algorithms. No scenario identifier is passed to an adapter. */
export function createMaintenanceInvoker(catalog) {
  const handlers = {
    'answer.render': ({topic, value}) => [
      {concept: 'simple-answer', topic, value, text: `The ${topic} is ${value}.`},
    ],
    'eligibility.render': ({equipmentId, modelId}) => [
      {concept: 'eligibility-report', equipmentId,
        text: `${equipmentId} needs service. A procedure exists for ${modelId}.`},
    ],
    'service.calculate': ({equipmentId, minutes, rateCentsPerHour}) => {
      const numerator = minutes * rateCentsPerHour;
      if (!Number.isSafeInteger(numerator) || minutes < 1 || rateCentsPerHour < 0)
        throw new RangeError('Invalid or unsafe maintenance price inputs');
      return [{concept: 'service-estimate', equipmentId, cents: Math.ceil(numerator / 60)}];
    },
    'budget.compare': ({equipmentId, cents, maxCents}) => [
      {concept: 'service-decision', equipmentId, withinBudget: cents <= maxCents},
    ],
    'quote.render': ({equipmentId, cents, withinBudget}) => [
      {concept: 'quote-report', equipmentId, cents, withinBudget,
        text: `The service estimate for ${equipmentId} is ${cents} euro-cents. ` +
          (withinBudget ? 'The estimate is within the declared budget.' : 'The estimate exceeds the declared budget.')},
    ],
  };
  return async call => {
    const handler = handlers[call.tool.handler];
    if (!handler) throw new Error('Unknown maintenance handler ' + call.tool.handler);
    return makeNativeObservation({operation: call.operation, tool: call.tool.name,
      outcome: 'ok', facts: handler(call.args), catalog});
  };
}
