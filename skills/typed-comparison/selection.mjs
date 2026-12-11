const slots=(wire,key)=>wire.slots.filter(slot=>slot.key===key);
const one=(wire,key)=>slots(wire,key).length===1?slots(wire,key)[0]:undefined;
const roles=(wire,allowed)=>wire.slots.every(slot=>allowed.includes(slot.key));
const label=value=>typeof value==='string'&&value.trim()&&value.length<=220;
const goal='semantic-goal.query';

export function validateSelectionFrame(frame){
    const selectors=['property','theme','either'];
    const allowed=['id','type','predicate','dimension','direction','alternatives','container','nominal','marker','degree','tense','asked'];
    return Object.keys(frame).every(key=>allowed.includes(key))&&label(frame.predicate)&&selectors.includes(frame.alternatives)&&
        (!frame.container||['theme','property'].includes(frame.container)&&label(frame.nominal))&&
        (!frame.nominal||Boolean(frame.container))&&
        (!frame.marker||['most','least','more','less','time'].includes(frame.marker)&&label(frame.degree))&&
        (!frame.degree||Boolean(frame.marker))&&
        (!frame.asked||['agent','theme','topic'].includes(frame.asked))&&
        (!frame.tense||['present','past'].includes(frame.tense))&&
        ['less','greater'].includes(frame.direction);
}

/** Consume the original checked circuit only, including each alternative. */
export function lowerBinarySelection(checked,frames){
    const [root]=checked.wires;
    if(root?.type!==goal)return null;
    const byId=new Map(checked.wires.map(wire=>[wire.id,wire]));
    const deref=slot=>slot?.kind==='ref'?byId.get(slot.value.$ref):undefined;
    const matches=frames.flatMap(frame=>{
        if(one(root,'concept')?.value!==frame.predicate||
            frame.tense&&one(root,'tense')?.value!==frame.tense||
            frame.asked&&(one(root,frame.asked)?.kind!=='atom'||one(root,frame.asked).value!=='asked'))return [];
        const parent=frame.container?deref(one(root,frame.container)):root;
        if(parent?.type!==goal||frame.container&&(parent===root||one(parent,'concept')?.value!==frame.nominal))return [];
        if(frame.marker&&one(parent,frame.marker)?.value!==frame.degree)return [];
        const rootRoles=['concept',frame.tense&&'tense',frame.asked,frame.container].filter(Boolean);
        const parentRoles=[frame.alternatives,frame.marker].filter(Boolean);
        if(parent===root?!roles(root,[...rootRoles,...parentRoles]):
            !roles(root,rootRoles)||!roles(parent,['concept',...parentRoles]))return [];
        const seen=new Set([root.id,parent.id]);
        let group;
        if(frame.alternatives==='either')group=parent;
        else {
            group=deref(one(parent,frame.alternatives));
            if(group?.type!==goal||seen.has(group.id)||!roles(group,['either']))return [];
            seen.add(group.id);
        }
        const choices=slots(group,'either');
        if(choices.length!==2)return [];
        const names=choices.map(choice=>{
            if(choice.kind==='string')return choice.value;
            const object=deref(choice);
            if(object?.type!==goal||seen.has(object.id)||!object.slots.length||!roles(object,['name']))return null;
            seen.add(object.id);
            return object.slots.map(slot=>slot.value).join(' ');
        });
        if(!names.every(label)||names[0]===names[1]||seen.size!==checked.wires.length)return [];
        return [{left:names[0],right:names[1],dimension:frame.dimension.name,direction:frame.direction}];
    });
    return matches.length===1?matches[0]:null;
}
