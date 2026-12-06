// Pure framing and stability logic. Only explicit stable gross readings in kg are accepted.
export function parseScaleFrame(protocol,raw){
 if(typeof raw!=='string'||raw.length>80)return null
 const pattern=protocol==='stable_gross_csv'?/^ST,GS,(\+?[0-9]{1,9}(?:\.[0-9]{1,3})?),kg$/:protocol==='stable_gross_ascii'?/^ST +GS +(\+?[0-9]{1,9}(?:\.[0-9]{1,3})?) +kg$/:null
 const match=pattern?.exec(raw)
 if(!match||match[0]!==raw)return null
 const parts=match[1].replace('+','').split('.')
 const mills=Number(parts[0])*1000+Number((parts[1]??'').padEnd(3,'0'))
 return Number.isSafeInteger(mills)?mills:null
}
export function createScaleFramer(onFrame,onInvalid){
 let buffer='',discard=false
 return {push(chunk){
  for(const ch of chunk){
   if(ch==='\r'||ch==='\n'){
    if(discard){discard=false;buffer='';continue}
    if(buffer.length){const line=buffer;buffer='';onFrame(line)}
   }else if(!discard){
    if(ch<' '||ch>'~'||buffer.length>=80){discard=true;buffer='';onInvalid()}
    else buffer+=ch
   }
  }
 },reset(){buffer='';discard=false}}
}
export function addScaleSample(window,raw,at,config){
 const weight=parseScaleFrame(config.protocol,raw),capacity=Math.round(Number(config.capacity_kg)*1000),division=Math.round(Number(config.division_kg)*1000)
 if(weight===null||!Number.isSafeInteger(at)||!Number.isSafeInteger(capacity)||!Number.isSafeInteger(division)||division<=0||weight>capacity||weight%division!==0)return {frames:[],weight:null,stable:false}
 const last=window.at(-1)
 if(last&&(at<last.at_ms||at-last.at_ms>3000||parseScaleFrame(config.protocol,last.raw)!==weight))window=[]
 else if(last&&at-last.at_ms<100)return {frames:window,weight,stable:window.length>=3&&last.at_ms-window[0].at_ms>=500}
 const frames=[...window,{raw,at_ms:at}].filter(f=>at-f.at_ms<=10000).slice(-10)
 return {frames,weight,stable:frames.length>=3&&at-frames[0].at_ms>=500}
}
