import {MAX_ROWS,MAX_COLUMNS,MAX_CELL,normalizeHeader} from './catalog-import'
const MAX_XML=4*1024*1024,MAX_ENTRIES=1500,MAX_TOTAL_XML=12*1024*1024
const MAIN='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG='http://schemas.openxmlformats.org/package/2006/relationships'
type Entry={name:string;method:number;flags:number;size:number;compressed:number;offset:number;crc:number}
const crc32=(bytes:Uint8Array)=>{let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0}
function xml(raw:string):Document{
 if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('El libro contiene declaraciones XML no admitidas.')
 const d=new DOMParser().parseFromString(raw,'application/xml')
 if(d.getElementsByTagName('parsererror').length)throw Error('El XML del libro no es válido.')
 return d
}
const direct=(e:Element,ns:string,name:string)=>Array.from(e.children).filter(n=>n.namespaceURI===ns&&n.localName===name)
const textContent=(e:Element)=>{const value=Array.from(e.getElementsByTagNameNS(MAIN,'t')).filter(t=>t.parentElement?.localName!=='rPh').map(t=>t.textContent??'').join('');if(value.length>MAX_CELL)throw Error('Una celda supera el límite permitido.');return value}
class Archive{
 private bytes:Uint8Array;private view:DataView;private entries=new Map<string,Entry>();private total=0;private cache=new Map<string,Document>()
 constructor(buffer:ArrayBuffer){
  this.bytes=new Uint8Array(buffer);this.view=new DataView(buffer)
  const size=buffer.byteLength
  if(size<22)throw Error('El libro XLSX no es válido.')
  let end=-1
  for(let i=size-22;i>=Math.max(0,size-65557);i--){if(this.u32(i)===0x06054b50&&i+22+this.u16(i+20)===size){end=i;break}}
  if(end<0||this.u16(end+4)!==0||this.u16(end+6)!==0)throw Error('Formato ZIP no admitido.')
  const count=this.u16(end+10),offset=this.u32(end+16),length=this.u32(end+12)
  if(count===0||count>MAX_ENTRIES||this.u16(end+8)!==count||offset+length!==end)throw Error('Estructura ZIP no admitida.')
  let cursor=offset
  for(let i=0;i<count;i++){
   if(cursor+46>end||this.u32(cursor)!==0x02014b50)throw Error('Directorio ZIP inválido.')
   const flags=this.u16(cursor+8),method=this.u16(cursor+10),crc=this.u32(cursor+16),compressed=this.u32(cursor+20),size=this.u32(cursor+24),nameLength=this.u16(cursor+28),extra=this.u16(cursor+30),comment=this.u16(cursor+32),local=this.u32(cursor+42)
   const next=cursor+46+nameLength+extra+comment
   if(next>end||this.u16(cursor+34)!==0||(flags&1)!==0||![0,8].includes(method)||local>=offset)throw Error('Entrada ZIP no admitida.')
   const name=new TextDecoder('utf-8',{fatal:true}).decode(this.bytes.subarray(cursor+46,cursor+46+nameLength))
   if(!name||name.startsWith('/')||name.includes('\\')||name.split('/').some(n=>n==='..'||n==='.')||this.entries.has(name))throw Error('Ruta ZIP no válida.')
   this.entries.set(name,{name,method,flags,size,compressed,offset:local,crc});cursor=next
  }
  if(cursor!==end)throw Error('Directorio ZIP incompleto.')
 }
 private u16(i:number){return this.view.getUint16(i,true)}
 private u32(i:number){return this.view.getUint32(i,true)}
 has(name:string){return this.entries.has(name)}
 async read(name:string):Promise<Document>{
  const cached=this.cache.get(name);if(cached)return cached
  const e=this.entries.get(name);if(!e)throw Error('El libro no contiene '+name+'.')
  if(e.size>MAX_XML||this.total+e.size>MAX_TOTAL_XML||e.offset+30>this.bytes.length||this.u32(e.offset)!==0x04034b50)throw Error('El contenido descomprimido supera el límite o es inválido.')
  const nameLength=this.u16(e.offset+26),extra=this.u16(e.offset+28),start=e.offset+30+nameLength+extra
  if(start+e.compressed>this.bytes.length||this.u16(e.offset+8)!==e.method||this.u16(e.offset+6)!==e.flags)throw Error('Cabecera ZIP incoherente.')
  const localName=new TextDecoder('utf-8',{fatal:true}).decode(this.bytes.subarray(e.offset+30,e.offset+30+nameLength))
  if(localName!==name)throw Error('Nombre de entrada ZIP incoherente.')
  const compressed=this.bytes.slice(start,start+e.compressed),chunks:Uint8Array[]=[]
  let size=0
  if(e.method===0){chunks.push(compressed);size=compressed.length}
  else{
   if(typeof DecompressionStream==='undefined')throw Error('Este navegador no admite lectura XLSX. Exporta la hoja como CSV.')
   const reader=new Blob([compressed.buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>e.size||size>MAX_XML)throw Error('Descompresión excede el límite declarado.');chunks.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  }
  if(size!==e.size)throw Error('Tamaño descomprimido incorrecto.')
  const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length}
  if(crc32(bytes)!==e.crc)throw Error('El libro contiene una entrada dañada.')
  this.total+=size
  const d=xml(new TextDecoder('utf-8',{fatal:true}).decode(bytes));this.cache.set(name,d);return d
 }
}
export type SheetRef={name:string;path:string}
export class XLSXBook{
 private constructor(private archive:Archive,public readonly sheets:SheetRef[]){}
 static async open(buffer:ArrayBuffer){
  const archive=new Archive(buffer)
  const workbook=await archive.read('xl/workbook.xml'),relations=await archive.read('xl/_rels/workbook.xml.rels')
  if(workbook.documentElement.namespaceURI!==MAIN||workbook.documentElement.localName!=='workbook')throw Error('Formato de libro XLSX no admitido.')
  const rels=new Map<string,string>()
  for(const r of Array.from(relations.getElementsByTagNameNS(PKG,'Relationship'))){
   if(r.getAttribute('TargetMode')==='External'||!r.getAttribute('Type')?.endsWith('/worksheet'))continue
   const id=r.getAttribute('Id'),target=r.getAttribute('Target')??'',path=target.startsWith('/')?target.slice(1):'xl/'+target
   if(!id||rels.has(id)||!/^xl\/worksheets\/[a-zA-Z0-9_.-]+\.xml$/.test(path)||!archive.has(path))throw Error('Referencia a hoja no válida.')
   rels.set(id,path)
  }
  const sheets=Array.from(workbook.getElementsByTagNameNS(MAIN,'sheet')).filter(s=>s.getAttribute('state')!=='hidden'&&s.getAttribute('state')!=='veryHidden').map(s=>({name:s.getAttribute('name')??'',path:rels.get(s.getAttributeNS(REL,'id')??'')??''})).filter(s=>s.name&&s.path)
  if(!sheets.length||sheets.length>100)throw Error('No se encontraron hojas visibles compatibles.')
  return new XLSXBook(archive,sheets)
 }
 async readSheet(index:number):Promise<string[][]>{
  const sheet=this.sheets[index];if(!sheet)throw Error('Selecciona una hoja válida.')
  const d=await this.archive.read(sheet.path),shared:string[]=[]
  if(d.documentElement.namespaceURI!==MAIN||d.documentElement.localName!=='worksheet')throw Error('La hoja no es válida.')
  if(this.archive.has('xl/sharedStrings.xml')){
   const strings=await this.archive.read('xl/sharedStrings.xml')
   for(const entry of Array.from(strings.getElementsByTagNameNS(MAIN,'si'))){shared.push(textContent(entry));if(shared.length>25000)throw Error('Demasiadas cadenas compartidas.')}
  }
  const data=direct(d.documentElement,MAIN,'sheetData')[0];if(!data)throw Error('No hay datos en la hoja.')
  const result:string[][]=[];let width=0
  for(const row of direct(data,MAIN,'row')){
   const cells:string[]=[];let previous=-1
   for(const c of direct(row,MAIN,'c')){
    if(direct(c,MAIN,'f').length)throw Error('La hoja contiene fórmulas. Convierte las celdas a valores antes de importar.')
    const ref=c.getAttribute('r')??'',m=/^([A-Z]{1,3})[1-9][0-9]*$/.exec(ref);if(!m)throw Error('Referencia de celda inválida.')
    let column=0;for(const ch of m[1])column=column*26+ch.charCodeAt(0)-64;column--
    const v=direct(c,MAIN,'v')[0]?.textContent??'',type=c.getAttribute('t')??'n'
    if(column<=previous)throw Error('Columnas repetidas o fuera de orden.');previous=column
    let value=''
    if(type==='s'){if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v))||shared[Number(v)]===undefined)throw Error('Cadena compartida no válida.');value=shared[Number(v)]}
    else if(type==='inlineStr'){const inline=direct(c,MAIN,'is')[0];value=inline?textContent(inline):''}
    else if(type==='e'&&v)throw Error('La hoja contiene errores de Excel.')
    else if(['n','str','b','d'].includes(type))value=v
    else if(v)throw Error('Tipo de celda no admitido.')
    if(value.length>MAX_CELL)throw Error('Una celda supera el límite permitido.')
    if(value.trim()!==''){if(column>=MAX_COLUMNS)throw Error('Hay demasiadas columnas.');cells[column]=value}
   }
   if(cells.some(v=>v?.trim())){width=Math.max(width,cells.length);result.push(cells);if(result.length>MAX_ROWS+1)throw Error('Divide la hoja en lotes de máximo 200 registros.')}
  }
  if(result.length<2)throw Error('Se necesita una cabecera y al menos una fila.')
  const header=result[0]
  if(header.length!==width||Array.from({length:width},(_,i)=>header[i]??'').some(v=>!v.trim()))throw Error('Cada columna utilizada necesita un encabezado.')
  const normalized=header.map(normalizeHeader);if(new Set(normalized).size!==normalized.length)throw Error('Hay encabezados repetidos.')
  return result.map(row=>Array.from({length:width},(_,i)=>row[i]??''))
 }
}
