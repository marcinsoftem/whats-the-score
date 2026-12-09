'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { getCurrentUser, signOut as signOutAction } from './actions'
import type { SessionUser } from './session'

type SessionContextType = {
  user: SessionUser | null
  /** Re-reads the session from the server (after login, profile change etc.). */
  refresh: () => Promise<SessionUser | null>
  signOut: () => Promise<void>
}

const SessionContext = createContext<SessionContextType | undefined>(undefined)

export function SessionProvider({
  initialUser,
  children,
}: {
  initialUser: SessionUser | null
  children: React.ReactNode
}) {
  const [user, setUser] = useState<SessionUser | null>(initialUser)

  // Keep in sync when the server layout re-renders (router.refresh()).
  useEffect(() => {
    setUser(initialUser)
  }, [initialUser])

  const refresh = useCallback(async () => {
    const u = await getCurrentUser()
    setUser(u)
    return u
  }, [])

  const signOut = useCallback(async () => {
    await signOutAction()
    setUser(null)
  }, [])

  return (
    <SessionContext.Provider value={{ user, refresh, signOut }}>
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession must be used within a SessionProvider')
  return ctx
}
