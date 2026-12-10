import { isGround } from '../lib/terms.mjs';
import { relevantRetrievalPatterns } from './retrieval-frontiers.mjs';

export function lookupGoalPattern({ goal }) {
    return [{ pattern: Object.fromEntries(Object.entries(goal).filter(([, value]) => isGround(value))) }];
}

export { relevantRetrievalPatterns as lookupPrerequisites };
