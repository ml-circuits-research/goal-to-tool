import {writeFileSync} from 'node:fs';
const [output]=process.argv.slice(2);
if(!output)throw Error('Pass a new fixture path');
let seed=680157;
const data=[];
const nouns=['heron','juniper','saffron','meadow','falcon','ember','willow','harbor','orchid','winter','maple','cedar'];
const statuses=['active','suspended'];
const cases=['change','same','terminal','missing','negation','conditional','reported','foreign','ambiguous','query','unscoped','rewritten'];
for(const dir of ['suspend','resume']){
  for(const kind of cases){
    for(let i=0;i<10;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const name=nouns[seed%nouns.length]+(i%4===3?'-'+(100+(seed>>>7)%800):'');
      const other=name+'-spare';
      const from=dir==='suspend'?statuses[0]:statuses[1], to=dir==='suspend'?statuses[1]:statuses[0];
      const command=[
        `${dir} task ${name} in this workspace.`,
        `${dir} the workspace task ${name}.`,
        `Please ${dir} the task ${name} in this workspace.`,
        `In this workspace, ${dir} the task ${name}.`,
      ][i%4];
      const variants={
        negation:`Do not ${dir} the task ${name} in this workspace.`,
        conditional:`If the check passes, ${dir} the task ${name} in this workspace.`,
        reported:`The operator said to ${dir} the task ${name} in this workspace.`,
        foreign:`${dir} the task ${name} in the other workspace.`,
        ambiguous:`${dir} the tasks ${name} and ${other} in this workspace.`,
        query:`Could you ${dir} the task ${name} in this workspace?`,
        unscoped:`${dir} the task ${name}.`,
      };
      const expectation={change:'changed',same:'unchanged',terminal:'ineligible',missing:'missing'}[kind]??'unauthorized';
      const circuit='@t semantic-goal.task concept="inspect" agent=assistant theme="target"';
      const tasks=[{id:other,status:from,circuit},...(kind==='missing'?[]:[{id:name,
        status:kind==='same'?to:kind==='terminal'?'completed':from,circuit}])];
      data.push({key:dir+'/'+kind+'/'+i,text:variants[kind]??command,action:dir,target:name,phase:kind==='rewritten'?'spelling':'original',
        from,to,tasks,expectation});
    }
  }
}
writeFileSync(output,JSON.stringify({seed:680157,data},null,2)+'\n',{flag:'wx'});
