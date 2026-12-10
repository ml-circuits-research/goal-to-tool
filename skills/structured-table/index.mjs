import {cognitiveRequest} from '../../tools/default/catalog.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {selectedTable} from './source.mjs';
import {matchingRows,tableQuery} from './query.mjs';

export {createTableSource} from './source.mjs';
export const tableInspectTool='table.inspect-schema';
export const tableFilterTool='table.filter-rows';
export const tableReadTool='table.read-result';
export const tableAnswerIntent='answer.selected-table';

export function tableIntentRouting({provider=tableReadTool}={}) {
    if(typeof provider!=='string'||!/^[-.a-z0-9]{1,96}$/u.test(provider))
        throw new TypeError('Expected a registered table provider name');
    return '@wanted_table_read routing.intent name="'+tableAnswerIntent+'" description="Read an answer from the selected typed table."\n'+
        '@supply_table_read routing.effect intent=$wanted_table_read tool="'+provider+'" cost=1\n';
}
const fields=[field('sop','string'),field('sourceId','string'),field('version','string')];
const sample={input:{sop:'@g semantic-goal.query concept="record" source="selected"',sourceId:'selected',version:'example'}};
const stop=(summary,status='not-found',value={})=>result(value,summary,{status,epistemic:'summary'});
const same=(left,right)=>JSON.stringify(left)===JSON.stringify(right);
const cite=(table)=>({sourceId:table.id,version:table.version,title:table.title});
const schema=table=>({...cite(table),record:table.record,identity:table.identity,columns:table.schema});
const rowIds=rows=>rows.map(row=>row.id);

function current(input,context) {
    context?.signal?.throwIfAborted();
    const source=context?.table;
    const table=selectedTable(typeof source==='function'?source():source);
    if(!table||table.id!==input?.sourceId||table.version!==input?.version) return null;
    const query=tableQuery(input.sop,table,{allowSelectedSource:context?.allowSelectedSource});
    return query ? {table,query} : null;
}

export function groundTableQuery(sop,{table,allowSelectedSource=false}={}) {
    const query=tableQuery(sop,table,{allowSelectedSource});
    if(!query) return null;
    return {status:'grounded',skill:'structured-table',intent:tableAnswerIntent,
        requestText:cognitiveRequest(tableAnswerIntent,{sop,sourceId:table.id,version:table.version}),
        evidence:{...cite(table),originalSemanticGoal:sop,
            ...(query.selectedOnly&&{sourceAuthorization:'host-selection'})}};
}

export const structuredTableTools=[
    {
        name:tableInspectTool,family:'table',kind:'read',inputFields:fields,sample,
        description:'Inspect the schema of the selected, immutable typed table and validate the source-bound query.',
        semantics:'A schema inspection identifies the selected table version and eligible column roles.',
        run(input,context) {
            const active=current(input,context);
            if(!active) return stop('Select the table referenced by this supported read.');
            return result(schema(active.table),'Inspected the selected table schema.',
                {epistemic:'candidate',evidence:[cite(active.table)]});
        }
    },
    {
        name:tableFilterTool,family:'table',kind:'read',inputFields:fields,sample,
        dependencies:[{tool:tableInspectTool,as:'schema'}],
        description:'Constrain eligible rows using the checked query and selected table schema.',
        semantics:'Filters are exact typed equality and inclusive integer bounds. Every filter must hold.',
        run(input,context) {
            const active=current(input,context);
            if(!active||!same(context?.evidence?.schema,schema(active.table)))
                return stop('The selected table or its inspected schema has changed.');
            const {table,query}=active;
            return result({...cite(table),rows:rowIds(matchingRows(table,query))},
                'Identified eligible rows in the selected table.',{epistemic:'candidate'});
        }
    },
    {
        name:tableReadTool,family:'table',kind:'read',inputFields:fields,sample,
        dependencies:[{tool:tableFilterTool,as:'eligible'}],
        description:'Verify the selected rows and produce a bounded projection or count with row and column witnesses.',
        semantics:'The output is entailed by the selected table version. Competing record identities require clarification.',
        run(input,context) {
            const active=current(input,context);
            if(!active) return stop('The requested table is no longer selected.');
            const {table,query}=active;
            const rows=matchingRows(table,query);
            const identity=cite(table);
            if(!same(context?.evidence?.eligible,{...identity,rows:rowIds(rows)}))
                return stop('The row evidence does not match the selected table.');
            const source=query.selectedOnly?{...identity,sourceAuthorization:'host-selection'}:identity;
            if(query.op==='count') {
                const witnesses=rowIds(rows);
                return result({...source,operation:'count',count:rows.length,rowIds:witnesses},
                    rows.length+(rows.length===1?' matching row.':' matching rows.'),
                    {evidence:[{...source,rowIds:witnesses,columnIds:query.filters.map(filter=>filter.column)}]});
            }
            if(!rows.length) return stop('The selected table has no matching row.');
            if(query.op==='cell'&&rows.length!==1) {
                const discriminator=table.schema.filter(column=>column.id!==table.identity&&
                    !query.columns.includes(column.id)&&
                    new Set(rows.map(row=>row.cells[column.id])).size>1);
                const narrowing=discriminator.map(column=>({columnId:column.id,label:column.label})).slice(0,4);
                const summary=narrowing.length?
                    'More than one row matches. What is the value for '+narrowing[0].label+'?':
                    'More than one row matches. Select a specific row in the table.';
                return stop(summary,'partial',{...source,reason:'ambiguous-identity',matchingRows:rows.length,narrowing});
            }
            if(rows.length>24) return stop('More than 24 rows match. Which column and value should narrow the result?',
                'partial',{...source,reason:'projection-limit',matchingRows:rows.length});
            const labels=query.columns.map(id=>({id,label:table.schema.find(col=>col.id===id).label}));
            const projection=rows.map(row=>({id:row.id,cells:query.columns.map(column=>({column,value:row.cells[column]}))}));
            const summary=query.op==='cell'?labels[0].label+' — '+String(projection[0].cells[0].value):
                projection.map(row=>row.cells.map((cell,i)=>labels[i].label+' — '+String(cell.value)).join(' · ')).join('\n');
            return result({...source,operation:query.op,columns:labels,rows:projection},summary,
                {evidence:projection.flatMap(row=>row.cells.map(({column,value})=>({...source,rowId:row.id,columnId:column,value})))});
        }
    }
];
