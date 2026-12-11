// Finite synthetic records for the independent evaluator and reproducible planner experiment.
import {createObligationSource} from './source.mjs';

export function makeArchive(size,{seed=1,source='archive',revision='r1',enumerationComplete=true,scopeVerified=true}={}){
    const label='Linden Research '+seed,anchor='owner-'+seed;
    const items=Array.from({length:size},(_,i)=>({
        id:'record-'+seed+'-'+i,
        membership:(i+seed)%5===0?'excluded':'member',
        date:String(2015+(i*13+seed)%14)+'-'+String(1+(i+seed)%12).padStart(2,'0')+'-03',
        precision:'day',
    }));
    return {source,revision,label,anchor,items,enumerationComplete,scopeVerified};
}
export function fixtureFamily(archive,name,{cost=1,emptyRead=false,relation:expectedRelation='published',
    orientation:expectedOrientation='forward',classKey:expectedClass='report',dateField:expectedDate='publication-date'}={}){
    const row=id=>archive.items.find(record=>record.id===id);
    const cite=id=>({id,url:'https://example.test/finite-archive/'+id,source:archive.source,sourceRevision:archive.revision});
    return createObligationSource({name,source:archive.source,revision:archive.revision,cost,
        resolve:({label})=>label===archive.label?{status:'ok',anchor:archive.anchor,evidence:[cite(archive.anchor)]}:null,
        enumerate:({anchor,relation,orientation})=>emptyRead||anchor!==archive.anchor||relation!==expectedRelation||orientation!==expectedOrientation?null:
            {items:archive.items.map(record=>record.id),enumerationComplete:archive.enumerationComplete,
                scopeVerified:archive.scopeVerified,evidence:[cite(archive.anchor+'-collection')]},
        classes:({items,classKey})=>classKey!==expectedClass?null:{rows:items.flatMap(entity=>{
            const record=row(entity);
            return record?[{entity,membership:record.membership,evidence:entity+'-class'}]:[];
        }),evidence:[cite(archive.anchor+'-class-ledger')]},
        dates:({items,dateField})=>dateField!==expectedDate?null:{rows:items.flatMap(entity=>{
            const record=row(entity);
            return record?[{entity,value:record.date,precision:record.precision,evidence:entity+'-date'}]:[];
        }),evidence:[cite(archive.anchor+'-date-ledger')]}
    });
}
export function fixtureQuestion(archive,{comparison='after',bound='2020-01-01',order='max'}={}){
    return '@answer semantic-goal.query concept="report" property=$event '+(order==='max'?'most':'least')+'="late"\n'+
        '@event semantic-goal.info concept="publish" agent=$owner time=$window\n'+
        '@owner semantic-goal.query '+archive.label.split(' ').map(name=>'name='+JSON.stringify(name)).join(' ')+'\n'+
        '@window semantic-goal.info concept="date" relation='+comparison+' theme='+JSON.stringify(bound);
}

export function evaluateArchive(archive,{comparison='after',bound='2020-01-01',order='max'}={}){
    // These synthetic fixtures contain exact ISO days by construction. JS date
    // arithmetic is independent of the production lexicographic day comparator.
    const limit=Date.parse(bound);
    const admits={after:d=>d>limit,since:d=>d>=limit,before:d=>d<limit,until:d=>d<=limit}[comparison];
    const records=archive.items.filter(row=>row.membership==='member'&&row.precision==='day'&&admits(Date.parse(row.date)));
    const choose=order==='max'?Math.max:Math.min;
    const best=choose(...records.map(row=>Date.parse(row.date)));
    return {winners:records.filter(row=>Date.parse(row.date)===best).map(row=>row.id).sort(),
        bestDate:Number.isFinite(best)?new Date(best).toISOString().slice(0,10):'',empty:records.length===0};
}
