'use client';

import { useSessionActivity } from '@/lib/telegram';

interface SessionActivityTrackerProps {
  /** Interval for heartbeat in ms (default: 30000) */
  heartbeatInterval?: number;
  /** Whether to track on focus events (default: true) */
  trackOnFocus?: boolean;
  /** Whether to track on visibility change (default: true) */
  trackOnVisibility?: boolean;
}

/**
 * Component that tracks session activity
 * Include this in your app layout to automatically track user activity
 */
export function SessionActivityTracker({
  heartbeatInterval = 30000,
  trackOnFocus = true,
  trackOnVisibility = true,
}: SessionActivityTrackerProps) {
  useSessionActivity({
    heartbeatInterval,
    trackOnFocus,
    trackOnVisibility,
  });

  // This component doesn't render anything
  return null;
}
