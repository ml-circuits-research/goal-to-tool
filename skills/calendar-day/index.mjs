import {parseSop} from '../../lib/sop.mjs';
import {field,result} from '../../tools/default/reasoning-common.mjs';
import {semanticTool} from '../../tools/default/semantic-tool.mjs';

export const calendarDay='calendar-day';
export const calendarInputs={monthLabel:'string',day:'integer',year:'integer'};
export const calendarFields={...calendarInputs,date:'string'};
export const calendarRoles={monthLabel:'topic',day:'quantity',year:'time'};

export function isIsoDay(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(value))return false;
    const [year,month,day]=value.split('-').map(Number);
    const leap=year%4===0&&(year%100!==0||year%400===0);
    return year>=1&&month>=1&&month<=12&&day>=1&&day<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
}

export function compileMonthVocabulary(source){
    const months=new Map();
    for(const row of parseSop(source).wires){
        if(row.type!=='calendar.month'||Object.keys(row).length!==4||typeof row.label!=='string'||
            !row.label||row.label.length>40||row.label.trim()!==row.label||
            !Number.isInteger(row.ordinal)||row.ordinal<1||row.ordinal>12||months.has(row.label))
            throw new TypeError('Invalid calendar month declaration');
        months.set(row.label,row.ordinal);
    }
    if(new Set(months.values()).size!==12)throw new TypeError('Incomplete calendar month vocabulary');
    return months;
}

export function normalizeCalendarDay({monthLabel,day,year},months){
    const month=months.get(monthLabel);
    if(!month||!Number.isInteger(day)||day<1||day>31||!Number.isInteger(year)||year<1||year>9999)return null;
    const date=[String(year).padStart(4,'0'),String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
    return isIsoDay(date)?date:null;
}

export function createCalendarNormalizer(months){
    return semanticTool({name:'reason.calendar-day',kind:'pure',family:'calendar-day',
        description:'Normalize explicit civil calendar components to one exact Gregorian day.',
        parameterOnly:true,nativeParameters:true,inputFields:[],
        parameters:Object.entries(calendarInputs).map(([key,type])=>field(key,type)),
        outputs:[field('date','string')],observedFacts:[{concept:calendarDay,fields:calendarFields,
            parameters:{monthLabel:'monthLabel',day:'day',year:'year'},outputs:{date:'date'}},
            {concept:'calendar-day-obstruction',fields:{...calendarInputs,reason:'string'},outcomes:['partial'],
                parameters:{monthLabel:'monthLabel',day:'day',year:'year'},provide:false}],
        run(args){
            const date=normalizeCalendarDay(args,months);
            return date?result({date},'The calendar components denote '+date+'.',
                {epistemic:'entailed',facts:[{concept:calendarDay,...args,date}]}):
                result({reason:'invalid-calendar-day'},'The calendar components do not establish a valid day.',
                    {status:'partial',epistemic:'summary',facts:[{concept:'calendar-day-obstruction',...args,reason:'invalid-calendar-day'}]});
        }
    });
}
