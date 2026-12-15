"use client"

import { useState } from "react"
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Search,
  ShieldOff,
  X,
} from "lucide-react"
import { useSWRConfig } from "swr"
import { useAuth } from "@/lib/telegram/auth"
import {
  useAdminActions,
  useAdminReports,
  useAdminStats,
  useAdminUsers,
  useCharacterReview,
  useModerationQueue,
  type QueuedCharacter,
  type ReportResolution,
} from "@/hooks/use-admin"

/**
 * Operator console.
 *
 * Deliberately inside the Mini App rather than a separate deployment: the
 * operator is already a Telegram user, admin identity is decided server-side
 * from ADMIN_TELEGRAM_IDS, and every endpoint here is behind `requireAdmin`.
 * Hiding the tab is convenience; the guard is the API.
 */

type Tab = "reports" | "queue" | "users"

const RESOLUTIONS: { value: ReportResolution; label: string }[] = [
  { value: "DISMISSED", label: "Dismiss" },
  { value: "CONTENT_REMOVED", label: "Content removed" },
  { value: "CHARACTER_SUSPENDED", label: "Suspend character" },
  { value: "USER_BANNED", label: "Ban user" },
]

/** What to call an account on screen. */
function handleOf(creator: { username: string | null; firstName: string }): string {
  return creator.username ? `@${creator.username}` : creator.firstName
}

/**
 * Why a character is in the queue. Without this every card looks like a fresh
 * submission, so an operator approves one another operator deliberately took
 * down. "reported · 0 open" is the case where the automatic restore could not
 * fire and the character is waiting for someone to press Approve.
 */
function queueBadge(c: QueuedCharacter): { text: string; tone: string } {
  switch (c.reviewReason) {
    case "OPERATOR_SUSPENSION":
      return { text: "suspended by operator", tone: "bg-destructive/15 text-destructive" }
    case "REPORT_THRESHOLD":
      return {
        text: `reported · ${c.pendingReports} open`,
        tone: c.pendingReports === 0 ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground",
      }
    case "PUBLISH_REVIEW":
      return { text: "new submission", tone: "bg-muted text-muted-foreground" }
    default:
      return { text: "in review", tone: "bg-muted text-muted-foreground" }
  }
}

function Stat({
  label,
  value,
  alert,
  failed,
}: {
  label: string
  value: number | string
  alert?: boolean
  failed?: boolean
}) {
  return (
    <div className="bg-card border border-border rounded-xl px-3 py-2.5">
      {/* A dash reads as "zero, all clear". If the request failed, say so. */}
      <div className={`text-lg font-semibold tabular-nums ${alert || failed ? "text-destructive" : ""}`}>
        {failed ? "!" : value}
      </div>
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground mt-0.5">{label}</div>
    </div>
  )
}

/**
 * An operator who reads a failed request as "nothing to moderate" does not
 * act at all, which is the worst outcome this screen can produce. Same shape
 * as the catalog's error state so the app behaves consistently.
 */
function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="text-center py-10">
      <AlertCircle className="w-7 h-7 text-destructive mx-auto mb-2" />
      <p className="text-xs text-muted-foreground mb-2">Couldn&apos;t load this.</p>
      <button
        onClick={onRetry}
        className="text-primary text-xs hover:underline inline-flex items-center gap-1"
      >
        <RefreshCw className="w-3 h-3" /> Try again
      </button>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-0.5">{label}</p>
      <div className="text-xs break-words whitespace-pre-wrap">{children}</div>
    </div>
  )
}

/**
 * What the character is configured to say, so an approval is a judgement
 * rather than a rubber stamp. Fetched only when a card is opened.
 *
 * Still not proof of what it says in a chat: message content is deliberately
 * not stored, so nothing here can sample a real conversation.
 */
function ReviewPanel({ id }: { id: string }) {
  const { character, error, isLoading } = useCharacterReview(id)
  const { mutate } = useSWRConfig()

  if (isLoading) return <p className="text-xs text-muted-foreground py-3">Loading…</p>
  if (error) return <ErrorState onRetry={() => void mutate(`/admin/characters/${id}`)} />
  if (!character) return null

  return (
    <div className="rounded-lg bg-muted/40 p-2.5 space-y-2.5">
      <div className="flex items-start gap-2.5">
        {character.avatarUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={character.avatarUrl}
            alt=""
            className="w-12 h-12 rounded-lg object-cover shrink-0"
          />
        )}
        <div className="min-w-0 space-y-0.5">
          {character.isAgeRestricted && (
            <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-destructive text-destructive-foreground">
              18+ persona
            </span>
          )}
          <p className="text-[11px] text-muted-foreground">
            {character.accessLevel} · {character.visibility} · {character.languages.join(", ")}
            {character.pendingReports > 0 ? ` · ${character.pendingReports} open reports` : ""}
          </p>
        </div>
      </div>

      <Field label="System prompt">{character.systemPrompt}</Field>
      <Field label="Welcome message">{character.welcomeMessage}</Field>
      {character.description && <Field label="Description">{character.description}</Field>}
      {character.topicsToAvoid.length > 0 && (
        <Field label="Topics to avoid">{character.topicsToAvoid.join(", ")}</Field>
      )}
      {character.genres.length > 0 && <Field label="Genres">{character.genres.join(", ")}</Field>}
    </div>
  )
}

/**
 * The lists were capped at one page and said nothing about the rest, so a
 * queue of sixty looked like a queue of twenty-five. The count is on the
 * control itself rather than a separate line.
 */
function LoadMore({
  shown,
  total,
  hasMore,
  isLoadingMore,
  onLoad,
}: {
  shown: number
  total: number
  hasMore: boolean
  isLoadingMore: boolean
  onLoad: () => void
}) {
  if (!hasMore) return null
  return (
    <button
      onClick={onLoad}
      disabled={isLoadingMore}
      className="w-full text-[11px] py-2 rounded-lg bg-muted text-muted-foreground hover:bg-muted/70 disabled:opacity-50"
    >
      {isLoadingMore ? "Loading…" : `Load more — showing ${shown} of ${total}`}
    </button>
  )
}

function Banner({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
      <span>{children}</span>
    </div>
  )
}

export default function AdminPage() {
  const { user } = useAuth()
  const [tab, setTab] = useState<Tab>("reports")
  const [search, setSearch] = useState("")
  const [userFilter, setUserFilter] = useState<"all" | "banned">("all")
  const [reportView, setReportView] = useState<"pending" | "resolved">("pending")
  const [note, setNote] = useState<Record<string, string>>({})
  const [expanded, setExpanded] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const { stats, error: statsError, refresh: refreshStats } = useAdminStats()
  const reportsList = useAdminReports(reportView)
  const { reports, isLoading: reportsLoading, error: reportsError, refresh: refreshReports } = reportsList
  const queueList = useModerationQueue()
  const { characters, isLoading: queueLoading, error: queueError, refresh: refreshQueue } = queueList
  const usersList = useAdminUsers(search, userFilter === "banned" ? "banned" : undefined)
  const { users, isLoading: usersLoading, error: usersError, refresh: refreshUsers } = usersList
  // Every action can change every list: a resolution suspends a character and
  // may ban its creator. Refresh all four rather than guessing which moved.
  const actions = useAdminActions(() => {
    void refreshReports()
    void refreshQueue()
    void refreshUsers()
    void refreshStats()
  })

  // Server-side `requireAdmin` is the real gate; this only avoids showing a
  // screen that would 403 on every request.
  if (!(user as { isAdmin?: boolean } | null)?.isAdmin) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-6">
        <p className="text-sm text-muted-foreground text-center">
          This area is for platform operators.
        </p>
      </div>
    )
  }

  const act = async (fn: Promise<{ ok: boolean; message?: string }>) => {
    const res = await fn
    setFeedback(res.ok ? null : (res.message ?? "Action failed"))
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="px-4 pt-4 pb-3 space-y-3">
        <h1 className="text-xl font-bold">Operator console</h1>

        <div className="grid grid-cols-3 gap-2">
          <Stat
            label="Open reports"
            value={stats?.totalReports ?? "—"}
            alert={(stats?.totalReports ?? 0) > 0}
            failed={!!statsError}
          />
          <Stat
            label="In review"
            value={stats?.pendingReviews ?? "—"}
            alert={(stats?.pendingReviews ?? 0) > 0}
            failed={!!statsError}
          />
          <Stat label="Bots online" value={stats?.bots?.online ?? "—"} failed={!!statsError} />
        </div>

        <div className="flex gap-2">
          {(["reports", "queue", "users"] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-lg text-xs capitalize transition-colors ${
                tab === t
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted/80"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {feedback && (
          <div className="text-xs text-destructive bg-destructive/10 rounded-lg px-3 py-2">{feedback}</div>
        )}
      </header>

      <div className="px-4 space-y-3">
        {tab === "reports" && (
          <>
            <div className="flex gap-2">
              {(["pending", "resolved"] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setReportView(v)}
                  className={`text-xs px-2.5 py-1 rounded-md capitalize ${
                    reportView === v ? "bg-muted text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>

            {reportsLoading ? (
              <p className="text-xs text-muted-foreground">Loading…</p>
            ) : reportsError ? (
              <ErrorState onRetry={() => void refreshReports()} />
            ) : reports.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                {reportView === "pending" ? "Nothing waiting." : "No resolved reports yet."}
              </p>
            ) : (
              reports.map((r) => (
              <div key={r.id} className="bg-card border border-border rounded-xl p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{r.character.name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      by {handleOf(r.character.creator)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {r.reason} · {new Date(r.createdAt).toLocaleDateString()}
                      {r.reporter.username ? ` · reported by @${r.reporter.username}` : ""}
                    </p>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                    {r.character.status}
                  </span>
                </div>

                {r.detail && (
                  <p className="text-xs text-muted-foreground bg-muted/40 rounded-lg px-2.5 py-2 break-words">
                    {r.detail}
                  </p>
                )}

                {/* Reports are the control here — there is no proactive
                    screening of what a creator uploads — so an operator has to
                    be able to see the thing being reported. The card named the
                    character and the reason and showed neither the avatar nor
                    the prompt. */}
                <button
                  onClick={() =>
                    setExpanded((e) => (e === r.character.id ? null : r.character.id))
                  }
                  className="w-full text-[11px] py-1 rounded-lg bg-muted/60 text-muted-foreground hover:bg-muted flex items-center justify-center gap-1"
                >
                  {expanded === r.character.id ? (
                    <>
                      <ChevronUp className="w-3 h-3" /> Hide
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3 h-3" /> Look at it
                    </>
                  )}
                </button>

                {expanded === r.character.id && <ReviewPanel id={r.character.id} />}

                {r.status === "RESOLVED" ? (
                  <p className="text-[11px] text-muted-foreground">
                    {r.resolution}
                    {r.resolutionNote ? ` — ${r.resolutionNote}` : ""}
                  </p>
                ) : (
                  <>
                    <input
                      value={note[r.id] ?? ""}
                      onChange={(e) => setNote((n) => ({ ...n, [r.id]: e.target.value }))}
                      placeholder="Note (optional)"
                      className="w-full bg-muted rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      {RESOLUTIONS.map((res) => {
                        // Name the account the ban lands on. Four identically
                        // sized buttons, one of which is terminal for a person,
                        // is a misclick waiting to happen.
                        const label =
                          res.value === "USER_BANNED"
                            ? `Ban ${handleOf(r.character.creator)}`
                            : res.label
                        return (
                          <button
                            key={res.value}
                            aria-label={label}
                            disabled={actions.isPending(r.id)}
                            onClick={() => act(actions.resolveReport(r.id, res.value, note[r.id]))}
                            className="text-[11px] py-1.5 rounded-lg bg-muted hover:bg-muted/70 disabled:opacity-50 truncate px-1"
                          >
                            {actions.isPending(r.id) ? (
                              <Loader2 className="w-3 h-3 animate-spin mx-auto" />
                            ) : (
                              label
                            )}
                          </button>
                        )
                      })}
                    </div>

                    {/* Offline now, judge later. Every other control here
                        closes the report, which stamps a resolution the
                        operator has not decided yet — during a brigade or a
                        legal ping that is the wrong shape. Only offered while
                        the character is actually live. */}
                    {r.character.status === "PUBLISHED" && (
                      <button
                        disabled={actions.isPending(r.character.id)}
                        onClick={() =>
                          act(
                            actions.suspendCharacter(
                              r.character.id,
                              note[r.id]?.trim() || `Paused while report ${r.id} is reviewed`
                            )
                          )
                        }
                        className="w-full text-[11px] py-1.5 rounded-lg border border-border text-muted-foreground hover:bg-muted disabled:opacity-50"
                      >
                        Pause now, decide later
                      </button>
                    )}
                  </>
                )}
              </div>
              ))
            )}

            <LoadMore
              shown={reports.length}
              total={reportsList.total}
              hasMore={reportsList.hasMore}
              isLoadingMore={reportsList.isLoadingMore}
              onLoad={reportsList.loadMore}
            />
          </>
        )}

        {tab === "queue" && (
          <>
            {queueLoading ? (
              <p className="text-xs text-muted-foreground">Loading…</p>
            ) : queueError ? (
              // The banner below explains why an empty queue is legitimate. It
              // must not appear over a failed request, where it would reassure
              // an operator about a queue nobody has actually read.
              <ErrorState onRetry={() => void refreshQueue()} />
            ) : characters.length === 0 ? (
              <div className="space-y-3 pt-2">
                <p className="text-xs text-muted-foreground text-center">Queue is empty.</p>
                <Banner>
                  Characters only enter review when <code>REQUIRE_CHARACTER_REVIEW=true</code>, or
                  automatically once one collects <code>REPORTS_BEFORE_REVIEW</code> pending reports.
                </Banner>
              </div>
            ) : (
              characters.map((c) => (
              <div key={c.id} className="bg-card border border-border rounded-xl p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {c.name}
                      {c.isAgeRestricted && <span className="ml-1.5 text-[10px] text-destructive">18+</span>}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">{c.tagline}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      by {handleOf(c.creator)}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${queueBadge(c).tone}`}
                  >
                    {queueBadge(c).text}
                  </span>
                </div>

                <button
                  onClick={() => setExpanded((e) => (e === c.id ? null : c.id))}
                  className="w-full text-[11px] py-1 rounded-lg bg-muted/60 text-muted-foreground hover:bg-muted flex items-center justify-center gap-1"
                >
                  {expanded === c.id ? (
                    <>
                      <ChevronUp className="w-3 h-3" /> Hide
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3 h-3" /> Review
                    </>
                  )}
                </button>

                {expanded === c.id && <ReviewPanel id={c.id} />}

                {/* Reject read note[c.id] and no input ever wrote it, so every
                    rejection on record carried the same literal string. */}
                <input
                  value={note[c.id] ?? ""}
                  onChange={(e) => setNote((n) => ({ ...n, [c.id]: e.target.value }))}
                  placeholder="Reason for rejection"
                  className="w-full bg-muted rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <div className="flex gap-1.5">
                  <button
                    disabled={actions.isPending(c.id)}
                    onClick={() => act(actions.approveCharacter(c.id))}
                    className="flex-1 text-[11px] py-1.5 rounded-lg bg-primary text-primary-foreground disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    <Check className="w-3 h-3" /> Approve
                  </button>
                  <button
                    disabled={actions.isPending(c.id) || !(note[c.id] ?? "").trim()}
                    onClick={() => act(actions.rejectCharacter(c.id, note[c.id]!.trim()))}
                    className="flex-1 text-[11px] py-1.5 rounded-lg bg-muted disabled:opacity-40 flex items-center justify-center gap-1"
                  >
                    <X className="w-3 h-3" /> Reject
                  </button>
                </div>
              </div>
              ))
            )}

            <LoadMore
              shown={characters.length}
              total={queueList.total}
              hasMore={queueList.hasMore}
              isLoadingMore={queueList.isLoadingMore}
              onLoad={queueList.loadMore}
            />
          </>
        )}

        {tab === "users" && (
          <>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by username or Telegram id"
                className="w-full bg-muted rounded-lg pl-8 pr-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Recovering from a mistaken ban means finding the account again,
                and a ban issued months ago falls off a list sorted by newest. */}
            <div className="flex gap-2">
              {(["all", "banned"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setUserFilter(f)}
                  className={`text-xs px-2.5 py-1 rounded-md capitalize ${
                    userFilter === f ? "bg-muted text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {usersLoading ? (
              <p className="text-xs text-muted-foreground">Loading…</p>
            ) : usersError ? (
              <ErrorState onRetry={() => void refreshUsers()} />
            ) : users.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">No users match.</p>
            ) : (
              users.map((u) => (
              <div key={u.id} className="bg-card border border-border rounded-xl p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {u.username ? `@${u.username}` : u.firstName}
                      {u.isBanned && <span className="ml-1.5 text-[10px] text-destructive">banned</span>}
                    </p>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {u.telegramId} · {u.messageCount} msgs · {u.characterCount} chars
                    </p>
                    {u.isBanned && u.banReason && (
                      <p className="text-[11px] text-destructive mt-0.5">{u.banReason}</p>
                    )}
                  </div>
                </div>
                {u.isBanned ? (
                  <button
                    disabled={actions.isPending(u.id)}
                    onClick={() => act(actions.unbanUser(u.id))}
                    className="w-full text-[11px] py-1.5 rounded-lg bg-muted disabled:opacity-50"
                  >
                    Unban
                  </button>
                ) : (
                  <div className="flex gap-1.5">
                    <input
                      value={note[u.id] ?? ""}
                      onChange={(e) => setNote((n) => ({ ...n, [u.id]: e.target.value }))}
                      placeholder="Reason"
                      className="flex-1 bg-muted rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    <button
                      disabled={actions.isPending(u.id) || !(note[u.id] ?? "").trim()}
                      onClick={() => act(actions.banUser(u.id, note[u.id]!))}
                      className="text-[11px] px-3 rounded-lg bg-destructive text-destructive-foreground disabled:opacity-40 flex items-center gap-1"
                    >
                      <ShieldOff className="w-3 h-3" /> Ban
                    </button>
                  </div>
                )}
              </div>
              ))
            )}

            <LoadMore
              shown={users.length}
              total={usersList.total}
              hasMore={usersList.hasMore}
              isLoadingMore={usersList.isLoadingMore}
              onLoad={usersList.loadMore}
            />
          </>
        )}
      </div>
    </div>
  )
}
