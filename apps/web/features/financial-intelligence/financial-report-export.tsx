'use client'
import {useState} from 'react'
import {serializeFinancialReportCsv,serializeFinancialReportJson} from './financial-report-export.mjs'
import type {FinancialReport} from './financial-report.mjs'
export function FinancialReportExport({report}:{report:FinancialReport}){
 const [message,setMessage]=useState('')
 function download(format:'csv'|'json'){
  let url:string|null=null
  try{
   const data=format==='csv'?serializeFinancialReportCsv(report):serializeFinancialReportJson(report)
   url=URL.createObjectURL(new Blob([data],{type:format==='csv'?'text/csv;charset=utf-8':'application/json;charset=utf-8'}))
   const anchor=document.createElement('a')
   anchor.href=url;anchor.download='agrodespacho-fi360-'+report.sources.actual.month_start+'-'+report.fingerprint.slice(0,12)+'.'+format
   document.body.appendChild(anchor);anchor.click();anchor.remove()
   setMessage('Se solicitó la descarga del informe mostrado. Verifica el archivo en tu navegador.')
  }catch{setMessage('No se pudo preparar el archivo. El informe permanece disponible en pantalla.')}
  finally{if(url){const objectUrl=url;setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}}
 }
 return <section className="panel fi-report-no-print"><h2>Exportar este informe</h2><p>Los archivos se generan a partir de la versión visible, sin volver a consultar los cierres ni los escenarios. Conserva el archivo en un dispositivo autorizado. El CSV utiliza punto decimal y separador de punto y coma; el JSON conserva las secciones, controles y referencias exactas.</p><div className="op-buttons"><button type="button" onClick={()=>download('csv')}>Exportar CSV</button><button type="button" className="secondary" onClick={()=>download('json')}>Exportar JSON</button><button type="button" className="secondary" onClick={()=>window.print()}>Imprimir / guardar como PDF</button></div><p role="status">{message}</p></section>
}
