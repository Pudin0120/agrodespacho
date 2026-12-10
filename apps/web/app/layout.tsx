import type { Metadata } from 'next'
import {Suspense} from 'react'
import {RecoveryLinkRedirect} from '../features/account/recovery-link-redirect'
import {cookies} from 'next/headers'
import {WorkspaceNavigation} from '../features/navigation/workspace-navigation'
import {normalizeTheme,NEXUS_THEME_COOKIE} from '../features/design/theme'
import {normalizeMotion,NEXUS_MOTION_COOKIE} from '../features/design/motion.mjs'
import '../features/design/fonts.css'
import '../features/design/tokens.css'
import './globals.css'
import './workspace.css'
import '../features/navigation/nexus-workspace.css'
import '../features/operations/nexus-operations.css'
import '../features/operations/nexus-logistics.css'
import '../features/finance/nexus-finance.css'
import '../features/design/components.css'
import '../features/design/nexus-interaction.css'
import '../features/account/nexus-auth.css'
import '../features/design/nexus-motion.css'
import '../features/design/nexus-ecosystem.css'
export const metadata: Metadata = {title:'AgroDespacho ERP',description:'Gestión agrocomercial empresarial'}
export default async function RootLayout({children}:{children:React.ReactNode}) {
 const preferences=await cookies(),theme=normalizeTheme(preferences.get(NEXUS_THEME_COOKIE)?.value),motion=normalizeMotion(preferences.get(NEXUS_MOTION_COOKIE)?.value)
 return <html lang="es-CO" data-theme={theme} data-motion={motion}><body><RecoveryLinkRedirect/><Suspense fallback={null}><WorkspaceNavigation initialTheme={theme} initialMotion={motion}/></Suspense>{children}</body></html>
}
