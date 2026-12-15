import { describe, expect, it } from 'vitest';
import { messageHandler } from '../../src/services/message-handler.service.js';

type Handler = {
  maybeSendGeneratedPhoto: (
    rawText: string,
    userText: string,
    character: Record<string, unknown>,
    user: Record<string, unknown>,
    botToken: string,
    chatId: number,
  ) => Promise<{ handled: boolean; cleanedText: string }>;
};

const call = (rawText: string, hasPhoto: boolean) =>
  (messageHandler as unknown as Handler).maybeSendGeneratedPhoto.call(
    messageHandler,
    rawText,
    'send me a pic',
    { characterId: 'char_1', hasPhoto, isAgeRestricted: false, name: 'Test', languages: ['en'] },
    { id: 'user_1', isPlus: false },
    'token',
    1,
  );

/**
 * PHOTO_PROTOCOL was appended whenever Replicate was configured — not when the
 * character actually had photos enabled. So a character whose creator turned
 * photos OFF was still told it could send them, emitted a <photo> tag, and the
 * user was charged 15 for a capability that was never switched on.
 */
describe('photo generation gating', () => {
  it('ignores a photo tag when the character has photos disabled', async () => {
    const result = await call('here you go <photo>a scene</photo> enjoy', false);

    expect(result.handled).toBe(false);
    // The tag is stripped rather than shown to the user as raw markup.
    expect(result.cleanedText).not.toContain('<photo>');
    expect(result.cleanedText).toContain('here you go');
  });

  it('leaves ordinary text alone', async () => {
    const result = await call('just talking', false);

    expect(result.handled).toBe(false);
    expect(result.cleanedText).toBe('just talking');
  });
});
