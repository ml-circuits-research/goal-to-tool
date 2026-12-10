/** Weighted arithmetic mean of finite samples. Nonnegative weights; positive total. */
export function weightedMean(samples){
 if(!Array.isArray(samples)||samples.length<1||samples.length>10000)throw new TypeError('Expected 1..10000 samples');
 let total=0,sum=0;
 for(const row of samples){if(!row||!Number.isFinite(row.value)||!Number.isFinite(row.weight)||row.weight<0)throw new TypeError('Finite values and nonnegative weights required');total+=row.weight;sum+=row.value*row.weight;}
 if(!Number.isFinite(total)||!Number.isFinite(sum)||total<=0)throw new RangeError('A finite positive weight sum is required');
 return {mean:sum/total,weightSum:total,count:samples.length};
}
