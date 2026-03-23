'use client';

import { useState } from 'react';
import { useSessions, type Session } from '@/lib/telegram';
import { useHaptic } from '@/lib/telegram';
import { formatDistanceToNow } from 'date-fns';

interface SessionItemProps {
  session: Session;
  onRevoke: (sessionId: string) => Promise<boolean>;
}

function SessionItem({ session, onRevoke }: SessionItemProps) {
  const [isRevoking, setIsRevoking] = useState(false);
  const haptic = useHaptic();

  const handleRevoke = async () => {
    if (session.isCurrent) return;

    haptic.light();
    setIsRevoking(true);

    const success = await onRevoke(session.id);

    if (success) {
      haptic.success();
    } else {
      haptic.error();
    }

    setIsRevoking(false);
  };

  const lastActive = formatDistanceToNow(new Date(session.lastActiveAt), {
    addSuffix: true,
  });

  return (
    <div className="flex items-center justify-between p-4 bg-card rounded-lg border">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium truncate">
            {session.deviceName || 'Unknown Device'}
          </span>
          {session.isCurrent && (
            <span className="px-2 py-0.5 text-xs bg-primary text-primary-foreground rounded-full">
              Current
            </span>
          )}
        </div>
        <div className="text-sm text-muted-foreground">
          {session.deviceType && <span>{session.deviceType}</span>}
          {session.ipAddress && (
            <span className="ml-2">{session.ipAddress}</span>
          )}
        </div>
        <div className="text-xs text-muted-foreground mt-1">
          Active {lastActive}
        </div>
      </div>

      {!session.isCurrent && (
        <button
          onClick={handleRevoke}
          disabled={isRevoking}
          className="ml-4 px-3 py-1.5 text-sm bg-destructive text-destructive-foreground rounded-md hover:bg-destructive/90 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isRevoking ? 'Revoking...' : 'Revoke'}
        </button>
      )}
    </div>
  );
}

export function SessionList() {
  const {
    sessions,
    isLoading,
    error,
    fetchSessions,
    revokeSession,
    revokeOtherSessions,
  } = useSessions();
  const [isRevokingAll, setIsRevokingAll] = useState(false);
  const haptic = useHaptic();

  const handleRevokeAll = async () => {
    haptic.medium();
    setIsRevokingAll(true);

    const success = await revokeOtherSessions();

    if (success) {
      haptic.success();
    } else {
      haptic.error();
    }

    setIsRevokingAll(false);
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-24 bg-muted animate-pulse rounded-lg"
          />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center p-6 bg-destructive/10 rounded-lg">
        <p className="text-destructive font-medium">Failed to load sessions</p>
        <p className="text-sm text-muted-foreground mt-1">{error}</p>
        <button
          onClick={fetchSessions}
          className="mt-4 px-4 py-2 bg-primary text-primary-foreground rounded-md"
        >
          Try Again
        </button>
      </div>
    );
  }

  const otherSessions = sessions.filter((s) => !s.isCurrent);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Active Sessions</h3>
        {otherSessions.length > 0 && (
          <button
            onClick={handleRevokeAll}
            disabled={isRevokingAll}
            className="text-sm text-destructive hover:text-destructive/80 disabled:opacity-50"
          >
            {isRevokingAll ? 'Revoking...' : 'Revoke All Others'}
          </button>
        )}
      </div>

      {sessions.length === 0 ? (
        <p className="text-center text-muted-foreground py-8">
          No active sessions found.
        </p>
      ) : (
        <div className="space-y-3">
          {/* Current session first */}
          {sessions
            .filter((s) => s.isCurrent)
            .map((session) => (
              <SessionItem
                key={session.id}
                session={session}
                onRevoke={revokeSession}
              />
            ))}

          {/* Other sessions */}
          {otherSessions.length > 0 && (
            <>
              <div className="text-sm text-muted-foreground pt-2">
                Other devices ({otherSessions.length})
              </div>
              {otherSessions.map((session) => (
                <SessionItem
                  key={session.id}
                  session={session}
                  onRevoke={revokeSession}
                />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
