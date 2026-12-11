import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {compileMonthVocabulary,normalizeCalendarDay} from './index.mjs';

const declarations=readFileSync(new URL('months.sop',import.meta.url),'utf8');
const months=compileMonthVocabulary(declarations);
test('calendar normalization respects Gregorian day bounds and declarative labels',()=>{
    for(const [monthLabel,day,year,date] of [
        ['January',31,2001,'2001-01-31'],['July',31,2004,'2004-07-31'],['August',31,2004,'2004-08-31'],
        ['September',31,2004,null],['February',29,1900,null],['February',29,2000,'2000-02-29'],
        ['February',29,2023,null],['June',0,2022,null],['December',31,1,'0001-12-31'],['June',7,0,null],
        ['unknown',1,2024,null],['March','1',2024,null],['March',1,10000,null]
    ])assert.equal(normalizeCalendarDay({monthLabel,day,year},months),date);
    const renamed=compileMonthVocabulary(declarations.replace('"February"','"Month Two"'));
    assert.equal(normalizeCalendarDay({monthLabel:'Month Two',day:29,year:2000},renamed),'2000-02-29');
    assert.throws(()=>compileMonthVocabulary(declarations.replace('ordinal=2\n','ordinal=1\n')),/Incomplete/);
    assert.throws(()=>compileMonthVocabulary(declarations.replace('"February"','"January"')),/Invalid/);
});
