# Agent Launchpad - Backend API

Backend API for Agent Launchpad Telegram Mini App.

## Tech Stack

- **Runtime:** Node.js 20+
- **Framework:** Express.js
- **Language:** TypeScript (strict mode)
- **Database:** PostgreSQL + Prisma ORM
- **Cache:** Redis
- **Validation:** Zod

## Getting Started

### Prerequisites

- Node.js 20+
- pnpm (or npm/yarn)
- PostgreSQL 16+
- Redis 7+

### Installation

```bash
# Install dependencies
pnpm install

# Copy environment variables
cp .env.example .env

# Edit .env with your configuration
```

### Database Setup

```bash
# Generate Prisma client
pnpm db:generate

# Run migrations
pnpm db:migrate

# Seed database (optional)
pnpm db:seed
```

### Development

```bash
# Start development server with hot reload
pnpm dev
```

### Docker

```bash
# Start all services (API, PostgreSQL, Redis)
docker-compose up -d

# Start with Prisma Studio (for database management)
docker-compose --profile dev up -d

# View logs
docker-compose logs -f api
```

### Production Build

```bash
# Build TypeScript
pnpm build

# Start production server
pnpm start
```

## API Endpoints

### Health Check

- `GET /api/health` - Basic health check
- `GET /api/health/ready` - Detailed health check with dependency status

### API v1 (Coming Soon)

- `/api/v1/auth` - Authentication
- `/api/v1/users` - User management
- `/api/v1/characters` - Character CRUD
- `/api/v1/payments` - Stars billing
- `/api/v1/reviews` - Reviews & ratings
- `/api/v1/analytics` - Analytics

## Scripts

| Script | Description |
|--------|-------------|
| `pnpm dev` | Start development server |
| `pnpm build` | Build for production |
| `pnpm start` | Start production server |
| `pnpm lint` | Run ESLint |
| `pnpm format` | Format with Prettier |
| `pnpm test` | Run tests |
| `pnpm db:generate` | Generate Prisma client |
| `pnpm db:migrate` | Run database migrations |
| `pnpm db:seed` | Seed database |
| `pnpm db:studio` | Open Prisma Studio |

## Project Structure

```
backend/
├── src/
│   ├── config/       # Environment & configuration
│   ├── controllers/  # Route controllers
│   ├── middleware/   # Express middleware
│   ├── models/       # Database models
│   ├── routes/       # API routes
│   ├── services/     # Business logic
│   ├── types/        # TypeScript types
│   ├── utils/        # Utility functions
│   ├── app.ts        # Express app setup
│   └── index.ts      # Entry point
├── prisma/
│   └── schema.prisma # Database schema
├── tests/
│   ├── unit/         # Unit tests
│   └── integration/  # Integration tests
└── docker-compose.yml
```
