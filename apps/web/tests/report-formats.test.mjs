import test from 'node:test'
import assert from 'node:assert/strict'
import {xlsx,pdf} from '../lib/report-formats.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
function entries(buf){
 const files=new Map(),b=Buffer.from(buf);let i=0
 while(b.readUInt32LE(i)===0x04034b50){const size=b.readUInt32LE(i+18),n=b.readUInt16LE(i+26),extra=b.readUInt16LE(i+28),name=b.subarray(i+30,i+30+n).toString(),start=i+30+n+extra;files.set(name,b.subarray(start,start+size).toString());i=start+size}
 assert.equal(b.readUInt32LE(i),0x02014b50);return files
}
test('OOXML explicit text, exact decimal and XML escaping',()=>{
 const data=xlsx([{name:'Prueba',rows:[['Concepto','Valor','Cantidad'],['=HYPERLINK("x")','1234567890123456.01',2],['Papa & <cebolla>','_x0041_',null]]}])
 const f=entries(data),s=f.get('xl/worksheets/sheet1.xml')
 assert.match(s,/t="inlineStr"/);assert.match(s,/=HYPERLINK\(&quot;x&quot;\)/);assert.doesNotMatch(s,/<f[ >]/);assert.match(s,/1234567890123456\.01/);assert.match(s,/t="n"><v>2<\/v>/);assert.match(s,/Papa &amp; &lt;cebolla&gt;/);assert.match(s,/_x005F_x0041_/)
 assert.ok(f.has('xl/styles.xml'));assert.throws(()=>xlsx([{name:'Invalid/Name',rows:[['a']]}]));assert.throws(()=>xlsx([{name:'X',rows:[['a'],['b','c']]}]))
})
test('PDF page offsets, pagination and literal escaping',()=>{
 const data=Buffer.from(pdf({title:'Prueba',subtitle:'Documento interno',lines:Array.from({length:93},(_,i)=>'Línea '+i+' (a) \\ final')})),s=data.toString('latin1')
 assert.match(s,/\/Count 3 /);assert.match(s,/Línea 92/);assert.match(s,/\\\(a\\\) \\\\/)
 const xref=Number(s.match(/startxref\n(\d+)/)[1]);assert.equal(s.slice(xref,xref+4),'xref')
 for(const [i,m] of [...s.matchAll(/^(\d{10}) 00000 n /gm)].entries())assert.equal(s.slice(Number(m[1]),Number(m[1])+String(i+1).length+6),(i+1)+' 0 obj')
})
if(process.env.AGRO_REPORT_TEST_DIR){
 const dir=process.env.AGRO_REPORT_TEST_DIR;mkdirSync(dir,{recursive:true})
 writeFileSync(join(dir,'sample.xlsx'),xlsx([{name:'Prueba',rows:[['Concepto','Valor'],['=1+1','1234567890123456.01'],['Papa & cebolla',50]]},{name:'Contexto',rows:[['Campo','Valor'],['Moneda','COP']]}]))
 writeFileSync(join(dir,'sample.pdf'),pdf({title:'Reporte interno',subtitle:'AgroDespacho',lines:Array.from({length:93},(_,i)=>'Línea '+i+' - Papa y cebolla')}))
}
