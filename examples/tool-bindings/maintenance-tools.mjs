/** Ordinary application functions: no SOP types, tool names, engine state or planner calls.
 * serviceCost returns the ceiling in euro-cents of minutes * hourly rate / 60.
 * compareCost reports whether an estimate is at most its budget. No repair is authorized.
 */
export function serviceCost(minutes, rateCentsPerHour) {
  const numerator = minutes * rateCentsPerHour;
  if (!Number.isSafeInteger(numerator) || minutes < 1 || rateCentsPerHour < 0)
    throw new RangeError('Invalid or unsafe maintenance price inputs');
  return { amountInCents: Math.ceil(numerator / 60) };
}
export function compareCost(cents, budgetCents) {
  return cents <= budgetCents;
}
export function answerText(topic, value) {
  return `The ${topic} is ${value}.`;
}
export function eligibilityText(equipmentId, modelId) {
  return `${equipmentId} needs service. A procedure exists for ${modelId}.`;
}
