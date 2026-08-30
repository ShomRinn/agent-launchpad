'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { decodeStartParam, readStartParamFromUrl } from '@/lib/telegram/start-param'

/**
 * Landing route. Telegram always opens the Mini App here, so this is the one
 * place that decides where the session actually starts.
 *
 * This used to be a server component doing an unconditional
 * `redirect('/catalog')`. That raced any client-side handling of a `startapp`
 * payload and won, so a character bot's "Buy Energy" button always dumped the
 * user on the catalog instead of the page it pointed at.
 */
export default function Home() {
  const router = useRouter()

  useEffect(() => {
    const target = decodeStartParam(readStartParamFromUrl())
    router.replace(target ?? '/catalog')
  }, [router])

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  )
}
