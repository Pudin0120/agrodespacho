import {moneyToMinor,minorToMoney} from './foundation.mjs'
import {ProjectionError} from './projection-ledger.mjs'
const check=(ok,code)=>{if(!ok)throw new ProjectionError(code)}
const money=moneyToMinor,fmt=minorToMoney,B=10000n
const round=(n,d)=>(n<0n?-1n:1n)*(((n<0n?-n:n)+d/2n)/d)
export function probabilityBounds(known,unknown){
 check(Number.isSafeInteger(known)&&Number.isSafeInteger(unknown)&&known>=0&&unknown>=0&&known+unknown<=10000,'INVALID_PROBABILITY_MASS')
 return {known_event_bps:known,unknown_bps:unknown,lower_bps:known,upper_bps:known+unknown,exact_bps:unknown===0?known:null}
}
export function discreteMoneyDistribution(rows){
 check(Array.isArray(rows)&&rows.length>=1&&rows.length<=9&&rows.every(r=>r&&Number.isSafeInteger(r.weight_bps)&&r.weight_bps>=0&&r.weight_bps<=10000)&&rows.reduce((n,r)=>n+r.weight_bps,0)===10000,'INVALID_PROBABILITY_MASS')
 const sorted=rows.filter(r=>r.weight_bps>0).map(r=>({n:money(r.amount),w:BigInt(r.weight_bps)})).sort((a,b)=>a.n<b.n?-1:a.n>b.n?1:0)
 const weighted=sorted.reduce((n,r)=>n+r.n*r.w,0n)
 function quantile(target){
  let mass=0n
  for(const r of sorted){mass+=r.w;if(mass>=target)return fmt(r.n)}
  throw new ProjectionError('INVALID_PROBABILITY_MASS')
 }
 function tail(target,upper=false){
  let remaining=target,total=0n
  for(const r of upper?[...sorted].reverse():sorted){
   const take=r.w<remaining?r.w:remaining
   total+=r.n*take;remaining-=take
   if(remaining===0n)break
  }
  check(remaining===0n,'INVALID_PROBABILITY_MASS')
  return fmt(round(total,target))
 }
 return {expected:fmt(round(weighted,B)),minimum:fmt(sorted[0].n),maximum:fmt(sorted.at(-1).n),p05:quantile(500n),p50:quantile(5000n),p95:quantile(9500n),lower_tail_mean_5_percent:tail(500n),upper_tail_mean_5_percent:tail(500n,true)}
}
