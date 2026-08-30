#!/bin/sh
# Apply pending migrations, then hand off to the real command.
#
# The image previously started `node dist/index.js` directly and never ran
# migrations; connectDatabase() only calls prisma.$connect(), so a deploy
# carrying a schema change came up against the old tables.
#
# `prisma migrate deploy` takes an advisory lock, so concurrent replicas are
# safe — the losers wait and then find nothing to do.
set -e

if [ "${SKIP_MIGRATIONS:-}" = "true" ]; then
  echo "SKIP_MIGRATIONS=true — not applying migrations"
else
  echo "Applying database migrations..."
  ./node_modules/.bin/prisma migrate deploy
fi

exec "$@"
