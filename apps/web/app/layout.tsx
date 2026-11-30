import type { Metadata } from 'next'
import './globals.css'
export const metadata: Metadata = {title:'AgroDespacho ERP',description:'Gestión agrocomercial empresarial'}
export default function RootLayout({children}:{children:React.ReactNode}) {
 return <html lang="es-CO"><body>{children}</body></html>
}
