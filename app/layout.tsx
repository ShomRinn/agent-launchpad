import type { Metadata, Viewport } from 'next'
import { Nunito, Comfortaa } from 'next/font/google'
import { Analytics } from '@vercel/analytics/next'
import { Providers } from '@/components/providers'
import './globals.css'

const nunito = Nunito({
  subsets: ["latin", "cyrillic"],
  variable: '--font-nunito',
});

const comfortaa = Comfortaa({
  subsets: ["latin", "cyrillic"],
  variable: '--font-comfortaa',
});

export const metadata: Metadata = {
  title: 'Agent Launchpad',
  description: 'AI Character Bot Marketplace - Create and chat with AI characters',
  generator: 'Next.js',
  applicationName: 'Agent Launchpad',
  keywords: ['AI', 'chatbot', 'Telegram', 'characters', 'marketplace'],
  icons: {
    icon: [
      {
        url: '/icon-light-32x32.png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon-dark-32x32.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon.svg',
        type: 'image/svg+xml',
      },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        {/* Telegram Mini App Script */}
        <script src="https://telegram.org/js/telegram-web-app.js" async />
      </head>
      <body className={`${nunito.variable} ${comfortaa.variable} font-sans antialiased`}>
        <Providers>
          {children}
        </Providers>
        <Analytics />
      </body>
    </html>
  )
}
