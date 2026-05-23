const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

(async () => {
  console.log('ELEVENLABS_API_KEY set?', !!process.env.ELEVENLABS_API_KEY);
  console.log('ELEVENLABS_API_KEY len:', process.env.ELEVENLABS_API_KEY?.length ?? 0);
  const cs = await prisma.character.findMany({
    where: { status: { not: 'DELETED' } },
    select: { id: true, name: true, hasVoice: true, voiceStyle: true, hasPhoto: true, artStyle: true, status: true, botUsername: true },
    orderBy: { createdAt: 'desc' },
  });
  for (const c of cs) {
    console.log(`- ${c.name} | bot=${c.botUsername ?? '(none)'} | status=${c.status} | hasVoice=${c.hasVoice} | voiceStyle=${c.voiceStyle ?? 'null'} | hasPhoto=${c.hasPhoto} | artStyle=${c.artStyle ?? 'null'}`);
  }
  await prisma.$disconnect();
})();
