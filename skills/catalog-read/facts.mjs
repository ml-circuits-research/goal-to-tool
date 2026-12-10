const identity={source:'string',revision:'string',record:'string'};
export const sourceRecordFacts=[
    {concept:'source-record',mode:'state',memory:'session',keys:['source','revision','record'],
        fields:{...identity,name:'string',url:'string'}},
    {concept:'source-field',mode:'state',memory:'session',keys:['source','revision','record','field'],
        fields:{...identity,field:'string',textValue:'string?',numericValue:'number?'}}
];
