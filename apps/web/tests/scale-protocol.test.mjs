import test from 'node:test'
import assert from 'node:assert/strict'
import {parseScaleFrame,createScaleFramer,addScaleSample} from '../lib/scale-protocol.mjs'
const profile={protocol:'stable_gross_csv',capacity_kg:2000,division_kg:0.5}
test('strict kg gross parsing in both profiles',()=>{
 assert.equal(parseScaleFrame('stable_gross_csv','ST,GS,+150.500,kg'),150500)
 assert.equal(parseScaleFrame('stable_gross_ascii','ST GS 0.000 kg'),0)
 for(const raw of ['US,GS,150,kg','ST,NT,150,kg','ST,GS,-150,kg','ST,GS,1e3,kg','ST,GS,150,lb','ST,GS,150.0001,kg','ST,GS,150,kg\n',' ST,GS,150,kg','ST,GS,150,kg extra'])assert.equal(parseScaleFrame(profile.protocol,raw),null,raw)
 assert.equal(parseScaleFrame('unknown','ST,GS,150,kg'),null)
})
test('framer handles split and combined frames, CRLF and invalid overflow',()=>{
 const lines=[];let invalid=0;const f=createScaleFramer(s=>lines.push(s),()=>invalid++)
 f.push('ST,GS,');f.push('150,kg\r\nST,GS,50,kg\n');f.push('x'.repeat(81)+'ST,GS,20,kg\r');f.push('ST,GS,0,kg\r')
 assert.deepEqual(lines,['ST,GS,150,kg','ST,GS,50,kg','ST,GS,0,kg']);assert.equal(invalid,1)
 f.push('bad\u0000ST,GS,20,kg\n');assert.equal(invalid,2);assert.equal(lines.length,3)
 f.push('partial');f.reset();f.push('ST,GS,10,kg\r');assert.equal(lines.at(-1),'ST,GS,10,kg')
})
test('sample stability requires count and elapsed time, resets on variation or delay',()=>{
 let s=addScaleSample([],'ST,GS,150,kg',1000,profile)
 s=addScaleSample(s.frames,'ST,GS,150,kg',1100,profile)
 s=addScaleSample(s.frames,'ST,GS,150,kg',1200,profile);assert.equal(s.stable,false)
 s=addScaleSample(s.frames,'ST,GS,150,kg',1500,profile);assert.equal(s.stable,true)
 s=addScaleSample(s.frames,'ST,GS,150.5,kg',1800,profile);assert.equal(s.frames.length,1);assert.equal(s.stable,false)
 s=addScaleSample(s.frames,'ST,GS,150.5,kg',5000,profile);assert.equal(s.frames.length,1)
 s=addScaleSample(s.frames,'ST,GS,150.5,kg',5000,profile);assert.equal(s.frames.length,1)
})
test('reject capacity, division, units, net and invalid timestamps',()=>{
 for(const raw of ['ST,GS,2000.5,kg','ST,GS,150.001,kg','ST,GS,150,lb','ST,NT,150,kg'])assert.deepEqual(addScaleSample([],raw,1000,profile),{frames:[],weight:null,stable:false})
 assert.equal(addScaleSample([],'ST,GS,150,kg',NaN,profile).stable,false)
})
test('bounded window',()=>{
 let s={frames:[]};for(let i=0;i<100;i++)s=addScaleSample(s.frames,'ST,GS,100,kg',i*600,profile)
 assert.equal(s.frames.length,10);assert.equal(s.stable,true);assert.equal(s.weight,100000)
})

test('high frequency devices still reach a real stable time window',()=>{
 let s={frames:[]};for(let i=0;i<100;i++)s=addScaleSample(s.frames,'ST,GS,100,kg',1000+i*20,profile)
 assert.equal(s.stable,true);assert.ok(s.frames.at(-1).at_ms-s.frames[0].at_ms>=500)
})
