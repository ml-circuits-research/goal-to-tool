import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {candidateFeatures,referenceCue,rankAntecedents} from './index.mjs';
const [corpus,dir,action='fit']=process.argv.slice(2);
if(!corpus||!dir||!['fit','evaluate'].includes(action))throw Error('Usage: node study.mjs CANARD_RELEASE OUTPUT_DIR [fit|evaluate]');
const hash=value=>createHash('sha256').update(value).digest('hex');
const fold=text=>text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ')??'';
const includes=(text,alias)=>(' '+text+' ').includes(' '+alias+' ');
const ph=/[\p{Lu}][\p{L}\p{M}\p{N}'’-]*(?:(?: (?:de|del|da|van|von|of|the))? [\p{Lu}][\p{L}\p{M}\p{N}'’-]*){0,5}/gu;
const generic=new Set(['a','about','after','all','also','and','as','at','before','by','for','from','he','his','her','how',
    'however','i','in','instead','it','no','not','on','one','only','she','some','then','the','there','this','they',
    'to','until','when','where','who','what','yes','you','cannotanswer','no answer']);
const pinned={train:'5877563d4258cf40d660cf2ff65935bf1d15573c7cd98e717ca86a0a6d457ed5',
    test:'7b01df7301734d7e76a14970965f0bf71b68f91d2ffd90eed16fef83bbd6a11f'};
async function read(split) {
    const bytes=await readFile(resolve(corpus,split+'.json'));
    if(hash(bytes)!==pinned[split])throw Error('Unexpected CANARD '+split+' checksum.');
    return JSON.parse(bytes);
}
function candidates(row) {
    const result=new Map(), history=row.History.slice(2), turnN=Number(row.Question_no);
    const question=fold(row.Question);
    for(let offset=history.length-2;offset>=Math.max(0,history.length-12);offset-=2){
        const [previous,span]=history.slice(offset,offset+2);
        if (!span || /^(?:cannotanswer|yes|no)[.!]?$/iu.test(span.trim())) continue;
        const turn=turnN-(history.length-offset)/2;
        const found=new Set();
        for(const match of span.matchAll(ph)) {
            if (match.index>0&&/[\p{L}\p{M}\p{N}]/u.test(span[match.index-1])) continue;
            const alias=match[0].replace(/^(?:The|A|An) /u,'');
            const id=fold(alias);
            if(id.length<3 || generic.has(id) || found.has(id) || includes(question,id)) continue;
            found.add(id);
            if(!result.has(id))result.set(id,{id,alias,turn,question:previous,span,offset:match.index,
                mentions:0,exactSpan:fold(span)===id,sourceId:row.QuAC_dialog_id,verified:true});
            result.get(id).mentions++;
        }
    }
    return [...result.values()].slice(0,24);
}
// Match the two local anchors surrounding the original pronoun. The rewrite
// can supply a label only for the replacement between those same anchors.
function alignedReferent(original,target,pronoun) {
    const words=original.split(' '), rewritten=target.split(' ');
    const index=words.indexOf(pronoun);
    const before=words.slice(Math.max(0,index-2),index), after=words.slice(index+1,index+3);
    if (!before.length || !after.length) return null;
    const aliases=new Set();
    const matches=(offset,expected)=>offset>=0&&expected.every((word,i)=>rewritten[offset+i]===word);
    for(let start=before.length;start<rewritten.length;start++){
        if(!matches(start-before.length,before))continue;
        for(let length=1;length<=7;length++){
            if(!matches(start+length,after))continue;
            const span=rewritten.slice(start,start+length);
            if(span.at(-1)==='s') span.pop();
            const alias=span.join(' ');
            if(alias&&alias!==pronoun) aliases.add(alias);
        }
    }
    return aliases.size===1?[...aliases][0]:null;
}
function make(row) {
    const cue=referenceCue(row.Question);
    if(!cue || row.History.length<4 || Number(row.Question_no)!==row.History.length/2) return null;
    const choices=candidates(row), original=fold(row.Question), target=fold(row.Rewrite);
    const aligned=alignedReferent(original,target,cue.pronoun);
    const exact=choices.find(item=>item.id===aligned);
    const prefixed=!exact&&aligned?.startsWith('the ')&&choices.find(item=>item.id===aligned.slice(4));
    const label=(exact||prefixed)?.id??null;
    return {cue,choices,turn:Number(row.Question_no),title:row.History[0],id:row.QuAC_dialog_id,
        label, ambiguous:!aligned, same:original===target,
        rows:choices.map(item=>candidateFeatures(cue,item,{turn:Number(row.Question_no),title:row.History[0]}))};
}
const order=value=>hash('antecedent-intuition-v1/'+value);
function summarizeGroups(groups,rawCount) {
    return {all:rawCount,eligible:groups.length,candidatePool:groups.filter(group=>group.choices.length).length,
        multiCandidate:groups.filter(group=>group.choices.length>1).length,
        singleLabel:groups.filter(group=>group.label).length,
        singleLabelWithCompetition:groups.filter(group=>group.label&&group.choices.length>1).length,
        unresolvedAlignment:groups.filter(group=>group.ambiguous).length,
        unchanged:groups.filter(group=>group.same).length,
        noLabel:groups.filter(group=>!group.label&&!group.ambiguous).length};
}
function fit(rows) {
    const weights=new Array(15).fill(0);
    let bias=-2;
    const learn=.06, reg=.0015;
    for(let pass=0;pass<20;pass++){
        for(const group of rows){
            if(group.ambiguous)continue;
            for(const [i,features] of group.rows.entries()){
                const wanted=group.label===group.choices[i].id?1:0;
                const prob=1/(1+Math.exp(-(bias+features.reduce((acc,x,j)=>acc+x*weights[j],0))));
                const delta=(wanted-prob)*(wanted?1.6:1)/Math.sqrt(group.choices.length);
                bias+=learn*delta;
                for(let j=0;j<weights.length;j++) weights[j]+=learn*(delta*features[j]-reg*weights[j]);
            }
        }
    }
    return {bias,weights};
}
function options(group,kind,model) {
    if (kind==='learned') return rankAntecedents({question:group.cue.text,turn:group.turn,sourceId:group.id,
        title:group.title,candidates:group.choices,model});
    return group.choices.map((candidate,index)=>{
        const x=group.rows[index];
        const score=kind==='recency'?x[0]:
            kind==='title'?x[2]+.5*x[3]+.1*x[0]:
            .28*x[0]+.20*x[4]+.22*x[8]+.21*x[9]+.09*x[10];
        return {id:candidate.id,score};
    }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
}
function assess(groups,ranks,gate) {
    let correct=0, falseLink=0, unknown=0, wrongTarget=0, ambiguous=0, raw=0,rawCompetitive=0, proposes=0;
    for(const [index,row] of groups.entries()){
        const [lead,runner]=ranks[index];
        if(!lead)continue;
        if(lead.id===row.label){
            raw++;
            rawCompetitive+=Number(row.choices.length>1);
        }
        if(lead.score<gate.score || (runner && lead.score-runner.score<=gate.margin)) continue;
        proposes++;
        if(lead.id===row.label)correct++;
        else if(row.ambiguous)ambiguous++;
        else if(row.label)wrongTarget++;
        else unknown++;
    }
    falseLink=unknown+wrongTarget+ambiguous;
    return {raw,rawCompetitive,correct,proposes,falseLink,unknown,wrongTarget,ambiguous,
        precision:proposes?correct/proposes:null};
}
const kinds=['recency','title','compatible','learned'];
function tune(groups,ranks) {
    let best={score:Infinity,margin:Infinity}, coverage=0;
    for(let a=0;a<=25;a++)for(let b=0;b<=15;b++){
        const gate={score:a/20,margin:b/50};
        const score=assess(groups,ranks,gate);
        if (score.correct<=coverage||score.precision<.9||score.unknown>groups.filter(row=>!row.label&&!row.ambiguous).length*.02)continue;
        best=gate;
        coverage=score.correct;
    }
    return best;
}
const test=await read('test');
const excluded=new Set(test.map(row=>fold(row.History[0])));
if(action==='fit'){
    const eligible=(await read('train')).filter(row=>!excluded.has(fold(row.History[0])));
    const fitRows=eligible.filter(row=>parseInt(order(fold(row.History[0])).slice(0,2),16)>=48);
    const calibrationRows=eligible.filter(row=>parseInt(order(fold(row.History[0])).slice(0,2),16)<48);
    const training=fitRows.map(make).filter(Boolean).sort((a,b)=>order(a.id+a.turn).localeCompare(order(b.id+b.turn)));
    const calibration=calibrationRows.map(make).filter(Boolean);
    const model=fit(training), methods={};
    for(const kind of kinds){
        const ranks=calibration.map(group=>options(group,kind,model)), gate=tune(calibration,ranks);
        methods[kind]={gate:Object.fromEntries(Object.entries(gate).map(([key,value])=>[key,Number.isFinite(value)?value:10])),
            metrics:assess(calibration,ranks,gate)};
    }
    const frozen={model,methods,training:summarizeGroups(training,fitRows.length),
        calibration:summarizeGroups(calibration,calibrationRows.length),excludedTitles:excluded.size};
    await writeFile(resolve(dir,'checkpoint.local.json'),JSON.stringify(frozen,null,2)+'\n');
    console.log(JSON.stringify(frozen,null,2));
} else {
    const frozen=JSON.parse(await readFile(resolve(dir,'checkpoint.local.json'),'utf8'));
    const groups=test.map(make).filter(Boolean), scores={}, errors=[];
    for(const kind of kinds){
        const ranks=groups.map(group=>options(group,kind,frozen.model));
        scores[kind]=assess(groups,ranks,frozen.methods[kind].gate);
        if(kind==='learned')for(const [index,group] of groups.entries()){
            const [lead,runner]=ranks[index];
            if(lead&&lead.id!==group.label && lead.score>=frozen.methods[kind].gate.score&&
                (!runner||lead.score-runner.score>frozen.methods[kind].gate.margin))
                errors.push({dialogue:group.id,turn:group.turn,category:group.label?'wrongTarget':group.ambiguous?'ambiguous':'noLabel',
                    chosen:lead.id,expected:group.label,confidence:lead.score});
        }
    }
    const report={groups:summarizeGroups(groups,test.length),scores,errors};
    await writeFile(resolve(dir,'test.local.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify({groups:report.groups,scores},null,2));
}
