'use client'
import {useEffect} from 'react'
import {recoveryDestination} from './recovery-destination.mjs'

// An implicit recovery link may return to the configured Site URL, rather
// than the redirect requested by the app. Never redeem credentials here.
export function RecoveryLinkRedirect(){
 useEffect(()=>{
  function inspect(){
   const target=recoveryDestination(window.location.pathname,window.location.search,window.location.hash)
   if(target){
    // Remove the original query/fragment from history before navigation.
    window.history.replaceState(window.history.state,'','/')
    window.location.replace(target)
   }
  }
  inspect()
  window.addEventListener('hashchange',inspect)
  return ()=>window.removeEventListener('hashchange',inspect)
 },[])
 return null
}
