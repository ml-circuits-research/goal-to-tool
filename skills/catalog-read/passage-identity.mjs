const titleKey=value=>value.normalize('NFC').replace(/[’‘]/gu,"'").replace(/[‐‑‒–]/gu,'-').trim()
    .toLocaleLowerCase('en-US').replace(/\s+/gu,' ');

/** A bounded explicit alias assertion about the source's own title. */
export function verifyPassageIdentity(passage,entity) {
    const {title,text,id}=passage??{};
    if(![title,text,id,entity].every(value=>typeof value==='string'&&value.length)||
        title.length>220||entity.length>220||text.length>12000)return null;
    if(titleKey(title)===titleKey(entity))return {kind:'exact-title',name:entity,title,id};
    const lead=text.slice(0,420);
    // Quotes and parentheses are syntax delimiters, not evidence on their own.
    const aliases=/^([^,()\n]{1,220})(?:, | \()(?:also known as|formerly known as|born as) (?:"([^"\n]{1,220})"|([^,.;()\n]{1,220}))(?=[,.)])/iu.exec(lead);
    if(!aliases||titleKey(aliases[1])!==titleKey(title)||titleKey(aliases[2]??aliases[3])!==titleKey(entity))return null;
    return {kind:'explicit-alias',name:entity,title,id,start:0,end:aliases[0].length,quote:aliases[0]};
}
