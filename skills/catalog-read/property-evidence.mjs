/** A property answer includes its resolved subject, value, and attributable source. */
export const verifiedProperty='verified-source-property';
export const verifiedSemanticProperty='verified-semantic-property';
export const propertyEffect={
    concept:verifiedProperty,inputRole:'input',parameters:{field:'field',entity:'entity'},required:true,
    fields:{input:'Record',entity:'string',selector:'Record',field:'string',summary:'string',citation:'Record',citations:'Records?',
        textValue:'string?',numericValue:'number?',typedValues:'Records?'}
};

/** A separate effect requires the provider to discharge the original semantic scope. */
export const semanticPropertyEffect={...propertyEffect,concept:verifiedSemanticProperty,required:false};
export const requiresSemanticEffect=reading=>reading.operation!=='property'||reading.obligations.length>0;

export function propertyObservation(input,entity,{selector,field,summary,citation,citations,textValue,numericValue,typedValues},
    concept=verifiedProperty) {
    return {concept,input,entity,selector,field,summary,citation,...(citations&&{citations}),
        ...(textValue!==undefined&&{textValue}),...(numericValue!==undefined&&{numericValue}),...(typedValues!==undefined&&{typedValues})};
}
