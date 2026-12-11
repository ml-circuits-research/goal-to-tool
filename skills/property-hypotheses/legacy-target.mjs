/** A legacy unmarked nominal can suggest an investigation, but cannot bind an asked role. */
export function unresolvedLegacyTarget(wire,slot,noun){
    if(wire.type!=='semantic-goal.query'||!noun||!wire.slots.every(entry=>
        ['concept','quantity','property','animacy','gender','inferred'].includes(entry.key)))return null;
    return {role:slot.key,slot,wire,kind:'unresolved-target',head:noun};
}
