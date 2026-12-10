const identity={source:'string',revision:'string',record:'string'};
export const sourceRecordFacts=[
    {concept:'source-focus',mode:'state',memory:'session',keys:['scope'],
        fields:{scope:'string',profile:'string',name:'string',selector:'Record'}},
    {concept:'source-record',mode:'state',memory:'session',keys:['source','revision','record'],
        fields:{...identity,name:'string',url:'string'}},
    {concept:'source-field',mode:'state',memory:'session',keys:['source','revision','record','field'],
        fields:{...identity,field:'string',selector:'Record',textValue:'string?',numericValue:'number?'}}
];
