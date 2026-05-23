const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const username = process.argv[2];
const amount = parseInt(process.argv[3], 10);

if (!username || !Number.isFinite(amount) || amount <= 0) {
  console.error('Usage: node grant-energy.cjs <username> <amount>');
  process.exit(1);
}

(async () => {
  const user = await prisma.user.findFirst({
    where: { username: { equals: username, mode: 'insensitive' } },
    select: { id: true, telegramId: true, username: true, firstName: true, bonusEnergy: true },
  });

  if (!user) {
    console.error(`No user found with username "${username}"`);
    process.exit(2);
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { bonusEnergy: { increment: amount } },
    select: { bonusEnergy: true },
  });

  console.log(
    `Granted ${amount}⚡ to @${user.username} (${user.firstName ?? '?'}, tg_id=${user.telegramId}). ` +
    `bonusEnergy: ${user.bonusEnergy} → ${updated.bonusEnergy}`,
  );

  await prisma.$disconnect();
})().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
