import { describe, expect, it } from 'vitest';
import { prisma } from '../../src/utils/db.js';
import { revenueService } from '../../src/services/revenue.service.js';
import { makeCharacter, makeUser } from './helpers.js';

/**
 * Regression lock for systematic creator underpayment.
 *
 * Per-message attribution increments are sub-cent — at the default rates a
 * creator share is ~0.0538 Stars. The ledger columns were Decimal(12,2), so
 * Postgres rounded on every UPDATE and 0.0538 accrued as 0.05: roughly 7% lost
 * per message, and gross/ai/infra/net stopped reconciling on the dashboard.
 */
describe('creator earnings precision', () => {
  async function attributeMessages(count: number) {
    const creator = await makeUser({ isCreator: true });
    const user = await makeUser();
    const character = await makeCharacter(creator);

    for (let i = 0; i < count; i += 1) {
      await revenueService.attributePaidMessage({
        characterId: character.id,
        userId: user.id,
        source: 'bonus',
        energyConsumed: 1,
        apiCostUsd: 0.0011,
      });
    }

    const row = await prisma.creatorEarning.findFirstOrThrow({
      where: { characterId: character.id },
    });
    return { row, creator, character };
  }

  it('keeps sub-cent precision on a single message', async () => {
    const { row } = await attributeMessages(1);

    const share = Number(row.creatorShare);
    expect(share).toBeGreaterThan(0);
    // Would have been rounded to 0.05 (or 0) by Decimal(12,2).
    expect(share.toString()).toMatch(/\.\d{3,}/);
  });

  it('accumulates without losing a fraction per message', async () => {
    const single = await attributeMessages(1);
    const many = await attributeMessages(20);

    const one = Number(single.row.creatorShare);
    const twenty = Number(many.row.creatorShare);

    // Exact multiple — no per-UPDATE rounding drift.
    expect(twenty).toBeCloseTo(one * 20, 6);
  });

  // Tolerance is 1e-6, not 1e-8: each increment rounds at the column's own
  // 8-decimal floor, so a handful of messages accumulate ~1e-8 of residue.
  // That is 0.01 Stars per million messages, versus the 0.0038 PER MESSAGE
  // that Decimal(12,2) was discarding.
  it('keeps the breakdown reconciling', async () => {
    const { row } = await attributeMessages(7);

    const gross = Number(row.grossRevenue);
    const ai = Number(row.aiCosts);
    const infra = Number(row.infraCosts);
    const net = Number(row.netRevenue);
    const creator = Number(row.creatorShare);
    const platform = Number(row.platformShare);

    expect(net).toBeCloseTo(gross - ai - infra, 6);
    expect(creator + platform).toBeCloseTo(net, 6);
  });

  it('the summary agrees with the ledger row', async () => {
    const { row, creator } = await attributeMessages(13);

    const summary = await revenueService.getCreatorSummary(creator.id);

    expect(summary.totalEarned).toBeCloseTo(Number(row.creatorShare), 6);
  });
});
