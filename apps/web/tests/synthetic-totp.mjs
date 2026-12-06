import {createHmac} from 'node:crypto'
// Synthetic local CI only. Never log or persist a real authenticator seed.
export function syntheticTotp(secret,now=Date.now()){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',values=String(secret).replace(/=+$/,'').toUpperCase(),bytes=[]
 let bits=0,acc=0
 for(const ch of values){const n=alphabet.indexOf(ch);if(n<0)throw Error('Invalid synthetic TOTP seed');acc=(acc<<5)|n;bits+=5;if(bits>=8){bits-=8;bytes.push((acc>>bits)&255)}}
 if(bytes.length<10)throw Error('Invalid synthetic TOTP seed')
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)))
 const mac=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=mac[mac.length-1]&15
 return ((mac.readUInt32BE(offset)&0x7fffffff)%1000000).toString().padStart(6,'0')
}
