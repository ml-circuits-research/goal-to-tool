const identity={source:'string',revision:'string',record:'string'};
export const sourceRecordFacts=[
    {concept:'source-focus',provide:false,mode:'state',memory:'session',keys:['scope'],
        fields:{scope:'string',turn:'integer',profile:'string',field:'string',name:'string',selector:'Record'}},
    {concept:'source-record',provide:false,mode:'state',memory:'session',keys:['source','revision','record'],
        fields:{...identity,name:'string',url:'string'}},
    {concept:'source-field',provide:false,mode:'state',memory:'session',keys:['source','revision','record','field'],
        fields:{...identity,field:'string',selector:'Record',turn:'integer',summary:'string',citation:'Record',textValue:'string?',numericValue:'number?'}}
];
