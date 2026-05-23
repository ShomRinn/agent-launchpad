import { prisma } from '../src/utils/db.js';

async function main(): Promise<void> {
  const cs = await prisma.character.findMany({
    select: { id: true, name: true, botUsername: true, status: true, botToken: true, createdAt: true, creatorId: true },
    orderBy: { createdAt: 'desc' },
  });
  for (const c of cs) {
    console.log(`- id=${c.id} | ${c.name} | bot=${c.botUsername ?? '(none)'} | status=${c.status} | hasToken=${!!c.botToken} | created=${c.createdAt.toISOString()}`);
  }
  console.log('total:', cs.length);
  await prisma.$disconnect();
}
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
