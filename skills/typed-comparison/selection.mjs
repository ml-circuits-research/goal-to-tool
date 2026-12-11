import {serializeCircuit} from '../../lib/sop.mjs';
import {compileSemanticMatcher} from '../semantic-matcher/index.mjs';

const graphTypes=new Set(['comparison.pattern','comparison.node','comparison.role','comparison.term']);
const isText=value=>typeof value==='string'&&value.trim()&&value.length<=220;
const own=(row,keys)=>Object.keys(row).every(key=>keys.includes(key));

export const isPatternDeclaration=row=>graphTypes.has(row.type);

export function compileSelections(frames,graph){
    if(!frames.length&&!graph.length)return ()=>null;
    if(!graph.length)throw Error('Selection requires declared circuit patterns');
    const compiled=compileSemanticMatcher(serializeCircuit(graph),{namespace:'comparison'});
    if(frames.some(row=>!own(row,['id','type','pattern','pattern_head','measure','degree','entity_class','dimension','direction'])||
        !compiled.patterns.includes(row.pattern?.$ref)||!['less','greater'].includes(row.direction)||
        ['pattern_head','measure','degree','entity_class'].some(key=>row[key]!==undefined&&!isText(row[key]))))
        throw Error('Invalid selection interpretation declaration');
    const active=[...new Set(frames.map(row=>row.pattern.$ref))];
    return checked=>{
        const matched=compiled.match(checked,{patterns:active});
        if(matched.status!=='matched')return null;
        const read=key=>matched.captures[key]?.value;
        const candidates=frames.filter(row=>row.pattern.$ref===matched.pattern&&
            row.pattern_head===read('head')&&row.measure===read('measure')&&row.degree===read('degree')&&
            row.entity_class===read('entityClass'));
        if(candidates.length!==1)return null;
        const selector=key=>{const value=read(key);return Array.isArray(value)?value.join(' '):value;};
        const left=selector('left'),right=selector('right');
        if(!isText(left)||!isText(right)||left===right)return null;
        const [frame]=candidates;
        return {left,right,dimension:frame.dimension.name,direction:frame.direction,
            ...(frame.entity_class&&{entityClass:frame.entity_class}),selectionProof:{pattern:matched.pattern,witness:matched.witness}};
    };
}
