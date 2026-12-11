// This shape uses the upstream wire's ordered property slots for day then year.
export function readCalendarComponents(wire,months){
    if(!wire||!months||wire.slots.some(slot=>slot.key==='concept'||slot.key==='theme'))return null;
    const names=wire.slots.filter(slot=>slot.key==='name');
    const parts=wire.slots.filter(slot=>slot.key==='property');
    if(names.length!==1||names[0].kind!=='string'||!months.has(names[0].value)||
        parts.length!==2||parts.some(slot=>slot.kind!=='string')||
        !/^[0-9]{1,2}$/u.test(parts[0].value)||!/^[0-9]{4}$/u.test(parts[1].value))return null;
    return {components:{monthLabel:names[0].value,day:Number(parts[0].value),year:Number(parts[1].value)},
        slots:[...names,...parts]};
}
