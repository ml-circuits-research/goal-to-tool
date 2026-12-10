import {parseSop} from '../../lib/sop.mjs';

export const grammarShards = Object.freeze([
    'clauses','context-property-frames','ellipsis','irregular-forms','pronouns',
    'property-frames','question-frames','templates-discourse','time-frames',
]);

export const array = value => value === undefined ? [] : Array.isArray(value) ? value : [value];
export const normalized = value => String(value??'').trim().replace(/\s+/gu,' ').toLowerCase();
const root = 'w.lang.en.';

export async function loadDialogueGrammar(read) {
    const groups = await Promise.all(grammarShards.map(async name=>parseSop(await read(name+'.sop')).wires));
    const rows = groups.flat();
    if (rows.some(row=>!row.type.startsWith(root) || typeof row['core.source'] !== 'string') ||
        new Set(rows.map(row=>row.id.$ref)).size !== rows.length) throw Error('Invalid source grammar inventory');
    const typed = type => rows.filter(row=>row.type===root+type);
    const leads = typed('ellipsis.lead').filter(row=>/^(?:and )?(?:what|how) about$/u.test(row.text))
        .sort((a,b)=>a.order-b.order);
    const pronouns = typed('pron').filter(row=>row.person===3 && array(row.case).includes('subject'));
    const wh = typed('wh').filter(row=>['person','place','time'].includes(row.asks));
    const temporal = [];
    for (const fixed of typed('fixed').filter(row=>row.role==='topic' && ['weekday','month'].includes(row.value))) {
        const frame = typed('frame').find(row=>row.name===fixed.frame && row.act==='ask');
        const lex = typed('lex').find(row=>row.name==='time.'+fixed.value);
        if (!frame || !lex) continue;
        for (const part of typed('part').filter(row=>row.frame===frame.name && row.is==='word')) {
            const heads = new Set(array(part.word).map(word=>/^(?:what|which) (day|month)\b/u.exec(word)?.[1]).filter(Boolean));
            for (const head of heads) temporal.push({head,topic:fixed.value,terms:new Set(array(lex.item)),frame,part,fixed,lex});
        }
    }
    const irregular = new Map();
    for (const row of typed('irregular_form').filter(row=>['past','past_participle'].includes(row.vform))) {
        const forms = irregular.get(row.lemma)??[];
        forms.push(row.form);
        irregular.set(row.lemma,forms);
    }
    return {leads,pronouns,wh,temporal,irregular,inventory:Object.fromEntries(grammarShards.map((name,i)=>[name,groups[i].length]))};
}
