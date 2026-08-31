"use client"

import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import { LegalDoc } from "@/components/legal-doc"
import { PRIVACY_MARKDOWN } from "@/lib/legal/privacy"

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background pb-16">
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur-sm border-b border-border px-4 py-3">
        <div className="flex items-center gap-3">
          <Link href="/profile" className="w-8 h-8 rounded-lg hover:bg-muted flex items-center justify-center">
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-lg font-bold">Privacy Policy</h1>
        </div>
      </div>

      <div className="p-4">
        <LegalDoc source={PRIVACY_MARKDOWN} />
      </div>
    </div>
  )
}
