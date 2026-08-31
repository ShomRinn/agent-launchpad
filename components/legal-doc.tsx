"use client"

import { Fragment } from "react"

/**
 * Renders one legal document.
 *
 * The terms and the privacy policy are kept as markdown so they can be read,
 * diffed and handed to a lawyer as prose rather than dug out of JSX. This
 * covers only the subset they use — headings, paragraphs, bullets, bold and
 * rules — rather than pulling in a markdown library for two pages.
 */

/** Splits on **bold** and renders the rest as plain text. */
function inline(text: string, keyPrefix: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-${i}`} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return <Fragment key={`${keyPrefix}-${i}`}>{part}</Fragment>
  })
}

type Block =
  | { kind: "h1" | "h2" | "h3"; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "hr" }

/** Groups consecutive bullet lines so a list renders as one <ul>. */
export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  let bullets: string[] = []

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ kind: "p", text: paragraph.join(" ") })
      paragraph = []
    }
  }
  const flushBullets = () => {
    if (bullets.length) {
      blocks.push({ kind: "ul", items: bullets })
      bullets = []
    }
  }
  const flushAll = () => {
    flushParagraph()
    flushBullets()
  }

  for (const raw of source.split("\n")) {
    const line = raw.trimEnd()

    if (!line.trim()) {
      flushAll()
      continue
    }
    if (line.startsWith("### ")) {
      flushAll()
      blocks.push({ kind: "h3", text: line.slice(4) })
      continue
    }
    if (line.startsWith("## ")) {
      flushAll()
      blocks.push({ kind: "h2", text: line.slice(3) })
      continue
    }
    if (line.startsWith("# ")) {
      flushAll()
      blocks.push({ kind: "h1", text: line.slice(2) })
      continue
    }
    if (line.trim() === "---") {
      flushAll()
      blocks.push({ kind: "hr" })
      continue
    }
    if (/^[-*] /.test(line.trim())) {
      flushParagraph()
      bullets.push(line.trim().slice(2))
      continue
    }

    flushBullets()
    paragraph.push(line.trim())
  }

  flushAll()
  return blocks
}

export function LegalDoc({ source }: { source: string }) {
  const blocks = parseMarkdown(source)

  return (
    <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
      {blocks.map((block, i) => {
        switch (block.kind) {
          case "h1":
            return (
              <h1 key={i} className="text-xl font-bold text-foreground pt-2">
                {inline(block.text, `h1-${i}`)}
              </h1>
            )
          case "h2":
            return (
              <h2 key={i} className="text-base font-semibold text-foreground pt-4">
                {inline(block.text, `h2-${i}`)}
              </h2>
            )
          case "h3":
            return (
              <h3 key={i} className="text-sm font-semibold text-foreground pt-2">
                {inline(block.text, `h3-${i}`)}
              </h3>
            )
          case "ul":
            return (
              <ul key={i} className="list-disc space-y-1.5 pl-5">
                {block.items.map((item, j) => (
                  <li key={j}>{inline(item, `li-${i}-${j}`)}</li>
                ))}
              </ul>
            )
          case "hr":
            return <hr key={i} className="border-border" />
          default:
            return <p key={i}>{inline(block.text, `p-${i}`)}</p>
        }
      })}
    </div>
  )
}
