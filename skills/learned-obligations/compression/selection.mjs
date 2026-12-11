import {stableKey} from '../../../lib/terms.mjs';
import {readLibrary,writeLibrary} from '../learn.mjs';

const compareText=(left,right)=>left<right?-1:left>right?1:0;

export const selectionRule='one-per-exact-typed-interface:min-declared-cost,min-operations,lexical-structural-key';

/** Select one verified expression for each interface seen in fit. */
export function selectLibrary(archive,entries){
    const templates=readLibrary(archive,entries);
    if(new Set(templates.map(template=>template.checks)).size>1)
        throw Error('Selection requires one verified fit cohort');
    const grammar=new Map(entries.map(entry=>[entry.effect,entry]));
    function describe(template){
        let cost=0,operations=0;
        const ports=new Map();
        function visit(expr,datatype){
            if(expr.role){
                if(ports.has(expr.role)&&ports.get(expr.role)!==datatype)
                    throw Error('Inconsistent fragment boundary datatype');
                ports.set(expr.role,datatype);
                return {role:expr.role};
            }
            const declaration=grammar.get(expr.effect);
            if(declaration?.output!==datatype||!Number.isFinite(declaration.cost)||declaration.cost<0)
                throw Error('Invalid declared operation cost or output');
            cost+=declaration.cost;
            operations++;
            const args=Object.fromEntries(Object.keys(expr.args).sort().map(name=>
                [name,visit(expr.args[name],declaration.inputs[name])]));
            return {effect:expr.effect,args};
        }
        const expression=visit(template.expression,template.output);
        // The closed schema rejects guard-bearing methods. Slot kinds preserve
        // the difference between scalar captures and referenced subqueries.
        const frontier=[...ports.entries()].sort(([a],[b])=>compareText(a,b));
        const interfaceKey=stableKey({shape:template.shape,output:template.output,frontier,guards:[]});
        return {template:{...template,expression},interfaceKey,expressionKey:stableKey(expression),cost,operations};
    }
    const groups=new Map();
    for(const template of templates){
        const record=describe(template);
        if(!groups.has(record.interfaceKey))groups.set(record.interfaceKey,[]);
        groups.get(record.interfaceKey).push(record);
    }
    const selected=[],coverage=[];
    for(const [interfaceKey,group] of [...groups].sort(([a],[b])=>compareText(a,b))){
        group.sort((left,right)=>left.cost-right.cost||left.operations-right.operations||
            compareText(left.expressionKey,right.expressionKey));
        const [best]=group;
        selected.push(best.template);
        coverage.push({interfaceKey,retained:best.expressionKey,cost:best.cost,operations:best.operations,
            verifiedExpressions:group.length});
    }
    return {library:writeLibrary(selected),archiveCount:templates.length,selectedCount:selected.length,coverage};
}
