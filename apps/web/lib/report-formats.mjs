// Small, bounded, dependency-free OOXML and PDF writers for internal ERP reports.
import {Buffer} from 'node:buffer'
const MAX_ROWS=2000,MAX_TEXT=4096
function safeText(v){
 const s=String(v??'')
 if(s.length>MAX_TEXT)throw Error('Export cell too long')
 return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'\ufffd')
}
function xml(v){return safeText(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll('_x','_x005F_x')}
const crcTable=Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0})
function crc32(b){let c=0xffffffff;for(const n of b)c=crcTable[(c^n)&255]^(c>>>8);return (c^0xffffffff)>>>0}
function zip(files){
 const parts=[],central=[];let offset=0
 for(const [name,content] of files){
  const n=Buffer.from(name),b=Buffer.from(content),crc=crc32(b),local=Buffer.alloc(30),dir=Buffer.alloc(46)
  local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(33,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(b.length,18);local.writeUInt32LE(b.length,22);local.writeUInt16LE(n.length,26)
  dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0x800,8);dir.writeUInt16LE(33,14);dir.writeUInt32LE(crc,16);dir.writeUInt32LE(b.length,20);dir.writeUInt32LE(b.length,24);dir.writeUInt16LE(n.length,28);dir.writeUInt32LE(offset,42)
  parts.push(local,n,b);central.push(dir,n);offset+=local.length+n.length+b.length
 }
 const cd=Buffer.concat(central),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16)
 return new Uint8Array(Buffer.concat([...parts,cd,end]))
}
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships',declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
function column(i){let s='';for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s}
export function xlsx(sheets){
 if(!Array.isArray(sheets)||!sheets.length||sheets.length>12)throw Error('Invalid sheet count')
 const names=new Set(),files=[]
 for(const [index,sheet] of sheets.entries()){
  if(!/^[\p{L}\p{N} _-]{1,31}$/u.test(sheet.name)||names.has(sheet.name.toLowerCase())||!Array.isArray(sheet.rows)||!sheet.rows.length||sheet.rows.length>MAX_ROWS)throw Error('Invalid sheet')
  names.add(sheet.name.toLowerCase())
  const width=sheet.rows[0].length
  if(!width||width>32||sheet.rows.some(r=>r.length!==width))throw Error('Invalid columns')
  const end=column(width-1)+sheet.rows.length
  const rows=sheet.rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
   const a=column(j)+(i+1),style=i===0?' s="1"':''
   if(v==null)return '<c r="'+a+'"'+style+'/>'
   if(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e15&&String(v).replace(/[^0-9]/g,'').length<=15)return '<c r="'+a+'"'+style+' t="n"><v>'+v+'</v></c>'
   // Explicit string cells cannot execute formulas, even if the input begins with "=".
   return '<c r="'+a+'"'+style+' t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>'
  }).join('')+'</row>').join('')
  files.push(['xl/worksheets/sheet'+(index+1)+'.xml',declaration+'<worksheet xmlns="'+main+'"><dimension ref="A1:'+end+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+Array.from({length:width},(_,j)=>'<col min="'+(j+1)+'" max="'+(j+1)+'" width="'+Math.min(45,Math.max(14,...sheet.rows.slice(0,100).map(r=>String(r[j]??'').length+2)))+'" customWidth="1"/>').join('')+'</cols><sheetData>'+rows+'</sheetData><autoFilter ref="A1:'+end+'"/></worksheet>'])
 }
 const overrides=sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')
 files.push(['[Content_Types].xml',declaration+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+overrides+'</Types>'])
 files.push(['_rels/.rels',declaration+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'])
 files.push(['xl/workbook.xml',declaration+'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>'])
 files.push(['xl/_rels/workbook.xml.rels',declaration+'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rIdStyles" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>'])
 files.push(['xl/styles.xml',declaration+'<styleSheet xmlns="'+main+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF20533D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'])
 return zip(files)
}
function printable(s){return safeText(s).replace(/[\r\n\t]/g,' ').replace(/[^\x20-\x7e\xa0-\xff]/gu,c=>'[U+'+c.codePointAt(0).toString(16).toUpperCase()+']')}
function wrap(s,width=86){
 let rest=printable(s),out=[]
 while(rest.length>width){let n=rest.lastIndexOf(' ',width);if(n<width/2)n=width;out.push(rest.slice(0,n));rest=rest.slice(n).trimStart()}
 out.push(rest);return out
}
const literal=s=>'('+s.replaceAll('\\','\\\\').replaceAll('(','\\(').replaceAll(')','\\)')+')'
export function pdf({title,subtitle,lines}){
 if(!Array.isArray(lines)||lines.length>MAX_ROWS)throw Error('PDF report too long')
 const body=lines.flatMap(l=>wrap(l))
 if(body.length>6000)throw Error('PDF report too long')
 const pages=[];for(let i=0;i<Math.max(1,body.length);i+=45)pages.push(body.slice(i,i+45))
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','','<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']
 for(const [i,p] of pages.entries()){
  const page=5+i*2,stream=page+1
  const text=['BT /F2 15 Tf 44 798 Td '+literal(printable(title).slice(0,62))+' Tj ET','BT /F1 9 Tf 44 778 Td '+literal(printable(subtitle).slice(0,86))+' Tj ET','0.2 0.3 0.2 RG 44 765 m 551 765 l S',...p.map((l,j)=>'BT /F1 9.5 Tf 44 '+(748-j*15)+' Td '+literal(l)+' Tj ET'),'BT /F1 9 Tf 44 42 Td '+literal('AgroDespacho | Página '+(i+1)+' de '+pages.length)+' Tj ET'].join('\n')
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+stream+' 0 R >>','<< /Length '+Buffer.byteLength(text,'latin1')+' >>\nstream\n'+text+'\nendstream')
 }
 objects[1]='<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(5+i*2)+' 0 R').join(' ')+'] >>'
 const parts=[Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n','latin1')],offsets=[0];let pos=parts[0].length
 for(const [i,o] of objects.entries()){offsets.push(pos);const b=Buffer.from((i+1)+' 0 obj\n'+o+'\nendobj\n','latin1');parts.push(b);pos+=b.length}
 parts.push(Buffer.from('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n'))
 return new Uint8Array(Buffer.concat(parts))
}
