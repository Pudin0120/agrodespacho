// Values share a positive denominator, so compare the exact cumulative numerator.
// When no funding deficit ever occurs, retain the existing time-zero convention.
export function recovery(values){
 let cumulative=0n,first=null,lastNegative=-1
 for(const [period,value] of values.entries()){
  cumulative+=value
  if(cumulative<0n)lastNegative=period
  else if(lastNegative>=0&&first===null)first=period
 }
 if(lastNegative<0)return {first_period:0,sustained_period:0}
 return {first_period:first,sustained_period:lastNegative===values.length-1?null:lastNegative+1}
}
