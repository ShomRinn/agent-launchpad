/**
 * Re-encrypt every stored bot token under the current BOT_ENCRYPTION_KEY.
 *
 * Run during a key rotation, after setting BOT_ENCRYPTION_KEY to the new value
 * and BOT_ENCRYPTION_KEY_PREVIOUS to the old one:
 *
 *   pnpm tsx scripts/reencrypt-bot-tokens.ts
 *
 * Safe to re-run. Rows already on the current key are rewritten identically
 * (a fresh IV each time), and a row that decrypts under neither key is
 * reported rather than destroyed.
 */
import { prisma } from '../src/utils/db.js';
import { decrypt, encrypt, isLegacyCiphertext } from '../src/utils/encryption.js';

async function main(): Promise<void> {
  const characters = await prisma.character.findMany({
    where: { botToken: { not: null } },
    select: { id: true, name: true, botToken: true },
  });

  let rewritten = 0;
  let alreadyCurrent = 0;
  const failed: Array<{ id: string; name: string }> = [];

  for (const character of characters) {
    if (!character.botToken) continue;

    let plaintext: string;
    try {
      plaintext = decrypt(character.botToken);
    } catch {
      failed.push({ id: character.id, name: character.name });
      continue;
    }

    if (!isLegacyCiphertext(character.botToken)) {
      alreadyCurrent += 1;
    }

    await prisma.character.update({
      where: { id: character.id },
      data: { botToken: encrypt(plaintext) },
    });
    rewritten += 1;
  }

  console.log(`re-encrypted ${rewritten}/${characters.length} bot tokens`);
  console.log(`  (${alreadyCurrent} were already on the versioned format)`);

  if (failed.length > 0) {
    console.error(`\n${failed.length} row(s) decrypt under NEITHER key — left untouched:`);
    for (const f of failed) console.error(`  ${f.id}  ${f.name}`);
    console.error('\nThose bots need their tokens re-entered by their creators.');
    process.exitCode = 1;
  }

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
