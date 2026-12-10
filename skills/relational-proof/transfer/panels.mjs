// Reserve record identities before generating alternate question forms.
function select(worlds, excluded, priorEntities, rank, confirmation) {
    const orderVersion = confirmation ? 'chain-confirmation-2026' : 'chain-v3';
    const assignment = confirmation ? 'assign-confirmation-2026' : 'assign-v3';
    const groups = [...worlds].sort(([a], [b]) => a.localeCompare(b)).map(([, rows]) => {
        const seen = new Set();
        return rows.filter(row => !excluded.has(row.id) && !priorEntities.has(row.entity.toLowerCase()))
            .sort((a, b) => rank(a.id,orderVersion).localeCompare(rank(b.id,orderVersion)))
            .filter(row => {
                if (seen.has(row.entity)) return false;
                seen.add(row.entity);
                return true;
            });
    });
    const selected = [];
    while (selected.length < 240 && groups.some(group => group.length)) {
        for (const group of groups) {
            if (group.length && selected.length < 240) selected.push(group.shift());
        }
    }
    return selected.sort((a,b) => rank(a.id,assignment).localeCompare(rank(b.id,assignment)))
        .map((row,index) => {
            const [first,last] = row.attributes;
            const forms = [
                [row.question],
                [confirmation ? 'What is the '+last+' of '+row.entity+"'s "+first+'?' :
                    'Tell me the '+last+' of '+row.entity+"'s "+first+'.'],
                [confirmation ? 'What '+last+' does '+row.entity+"'s "+first+' have?' :
                    'Which '+last+' does the '+first+' of '+row.entity+' have?'],
                ['What is the '+first+' of '+row.entity+'?', (confirmation ? 'And what' : 'What')+' is its '+last+'?']
            ];
            const form = index % forms.length;
            return {...row,frame:['of','possessive','relative','follow-up'][form],turns:forms[form]};
        });
}

export function selectTransferPanels(worlds, excluded, rank) {
    const development = select(worlds,excluded,new Set(),rank,false);
    const priorEntities = new Set(development.map(row => row.entity.toLowerCase()));
    const confirmation = select(worlds,excluded,priorEntities,rank,true);
    return {development,confirmation};
}
