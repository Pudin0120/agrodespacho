import test from 'node:test'
import assert from 'node:assert/strict'
import {boundedBody,boundedJson,BodyLimitError} from '../lib/bounded-body.mjs'
function request(parts,length){
 const stream=new ReadableStream({start(c){for(const p of parts)c.enqueue(typeof p==='string'?new TextEncoder().encode(p):p);c.close()}})
 return new Request('https://example.invalid/api',{method:'POST',headers:length===null?{}:{'Content-Length':String(length)},body:stream,duplex:'half'})
}
test('bounded parser accepts exact multipart bytes and valid JSON',async()=>{
 assert.equal(new TextDecoder().decode(await boundedBody(request(['ab','cd'],4),4)),'abcd')
 assert.deepEqual(await boundedJson(request(['{"a":','1}'],7),10),{a:1})
})
test('rejects missing, negative, oversized and contradictory lengths',async()=>{
 for(const [parts,length,limit,status] of [[['a'],null,5,411],[['a'],-1,5,411],[['a'],9,5,413],[['ab','cd'],2,5,413],[['ab'],4,5,400]]){
  await assert.rejects(()=>boundedBody(request(parts,length),limit),e=>e instanceof BodyLimitError&&e.status===status)
 }
})
test('rejects malformed UTF8, scalar JSON and arrays',async()=>{
 for(const parts of [[new Uint8Array([255])],['1'],['[]'],['{']]){
  const n=typeof parts[0]==='string'?parts[0].length:parts[0].byteLength
  await assert.rejects(()=>boundedJson(request(parts,n),8),e=>e.status===400)
 }
})
