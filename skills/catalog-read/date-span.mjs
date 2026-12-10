const monthNames=Array.from({length:12},(_,index)=>new Intl.DateTimeFormat('en',{
    month:'long',timeZone:'UTC',
}).format(new Date(Date.UTC(2000,index,1))));
const alphabet=monthNames.join('|');
const dayFirst=new RegExp('^(\\d{1,2}) ('+alphabet+') ([1-9]\\d{3})$','iu');
const monthFirst=new RegExp('^('+alphabet+') (\\d{1,2}),? ([1-9]\\d{3})$','iu');

/** Return the precise year entailed by a literal English year or full date. */
export function readYearSpan(value) {
    const year=/^([1-9]\d{2,3})(?: (BCE|BC|CE|AD))?$/u.exec(value);
    if(year)return {precision:'year',year:Number(year[1])*(/BC/u.test(year[2]??'')?-1:1)};
    const alternative=monthFirst.exec(value);
    const match=dayFirst.exec(value)??(alternative&&[value,alternative[2],alternative[1],alternative[3]]);
    if(!match)return null;
    const day=Number(match[1]), month=monthNames.findIndex(name=>name.toLowerCase()===match[2].toLowerCase());
    const fullYear=Number(match[3]), date=new Date(Date.UTC(fullYear,month,day));
    return date.getUTCDate()===day&&date.getUTCMonth()===month ? {precision:'day',year:fullYear}: null;
}
