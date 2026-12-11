/** A property answer includes its resolved subject, value, and attributable source. */
export const verifiedProperty='verified-source-property';
export const propertyEffect={
    concept:verifiedProperty,inputRole:'input',parameters:{field:'field',entity:'entity'},required:true,
    fields:{input:'Record',entity:'string',selector:'Record',field:'string',summary:'string',citation:'Record',citations:'Records?',
        textValue:'string?',numericValue:'number?',typedValues:'Records?'}
};

export function propertyObservation(input,entity,{selector,field,summary,citation,citations,textValue,numericValue,typedValues}) {
    return {concept:verifiedProperty,input,entity,selector,field,summary,citation,...(citations&&{citations}),
        ...(textValue!==undefined&&{textValue}),...(numericValue!==undefined&&{numericValue}),...(typedValues!==undefined&&{typedValues})};
}
