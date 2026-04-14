"use client"

import Link from "next/link"
import { ChevronLeft } from "lucide-react"

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center gap-3">
          <Link href="/profile" className="w-8 h-8 rounded-lg hover:bg-muted flex items-center justify-center">
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-lg font-bold">Privacy Policy</h1>
        </div>
      </div>

      <div className="p-4 space-y-4 text-sm text-muted-foreground">
        <p className="text-foreground font-medium">Last updated: April 2026</p>

        <section className="space-y-2">
          <h2 className="text-foreground font-semibold">1. Information We Collect</h2>
          <p>We collect your Telegram user ID, username, first name, last name, and language preference when you authenticate. We also collect usage data such as messages sent, characters interacted with, and purchase history.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-foreground font-semibold">2. How We Use Your Data</h2>
          <p>Your data is used to provide the service, personalize your experience, process payments, and improve the platform. We do not sell your personal data to third parties.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-foreground font-semibold">3. Message Data</h2>
          <p>Messages exchanged with AI characters are processed to generate responses. Message history is stored to maintain conversation context. You can delete your conversation history at any time.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-foreground font-semibold">4. Data Storage</h2>
          <p>Your data is stored securely on our servers. Bot tokens provided by creators are encrypted at rest. We implement industry-standard security measures to protect your information.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-foreground font-semibold">5. Third-Party Services</h2>
          <p>We integrate with Telegram for authentication and payments, and use AI language model providers to power character conversations. These services have their own privacy policies.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-foreground font-semibold">6. Your Rights</h2>
          <p>You can request access to, correction of, or deletion of your personal data. To exercise these rights, contact us through the Help Center.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-foreground font-semibold">7. Cookies and Local Storage</h2>
          <p>We use local storage to maintain your authentication session. No tracking cookies are used.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-foreground font-semibold">8. Changes to This Policy</h2>
          <p>We may update this privacy policy from time to time. We will notify users of significant changes through the app.</p>
        </section>
      </div>
    </div>
  )
}
