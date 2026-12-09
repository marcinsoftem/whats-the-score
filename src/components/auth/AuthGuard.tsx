'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from '@/lib/auth/SessionContext'
import { Preloader } from '@/components/ui/Preloader'

export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user } = useSession()
  const router = useRouter()

  useEffect(() => {
    if (!user) router.push('/login')
  }, [user, router])

  if (!user) {
    return <Preloader />
  }

  return <>{children}</>
}
