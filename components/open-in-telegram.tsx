'use client';

import { Send, ExternalLink } from 'lucide-react';

const BOT_USERNAME = process.env.NEXT_PUBLIC_BOT_USERNAME || '';

export function OpenInTelegram() {
  const tgLink = BOT_USERNAME ? `https://t.me/${BOT_USERNAME}` : null;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-6">
      <div className="flex max-w-sm flex-col items-center gap-6 text-center">
        <div className="h-20 w-20 rounded-2xl bg-gradient-to-br from-primary to-secondary flex items-center justify-center">
          <Send className="h-10 w-10 text-primary-foreground" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Open in Telegram</h1>
          <p className="text-sm text-muted-foreground">
            Agent Launchpad is a Telegram Mini App. Open it from inside Telegram to sign in with your account.
          </p>
        </div>

        {tgLink ? (
          <a
            href={tgLink}
            className="w-full py-3 px-6 rounded-xl bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
          >
            <ExternalLink className="h-4 w-4" />
            Open Bot in Telegram
          </a>
        ) : (
          <p className="text-xs text-muted-foreground">
            Search for the bot in Telegram and tap the Mini App button to launch.
          </p>
        )}
      </div>
    </div>
  );
}
