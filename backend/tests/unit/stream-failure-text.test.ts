import { describe, expect, it } from 'vitest';
import { messageHandler } from '../../src/services/message-handler.service.js';

type Handler = { composeStreamFailureText: (t: string) => string };
const compose = (t: string): string =>
  (messageHandler as unknown as Handler).composeStreamFailureText.call(messageHandler, t);

/**
 * When a stream returns nothing usable, `finalText` used to fall back to
 * `lastFrameText`, which starts as '…'. So the user was sent a literal
 * ellipsis as the character's reply, billed for it, and it was written into
 * the conversation history for the next turn to read back.
 */
describe('stream failure text', () => {
  it('is never an ellipsis or empty', () => {
    for (const input of ['hi', 'привет', '']) {
      const out = compose(input);
      expect(out.trim().length).toBeGreaterThan(3);
      expect(out).not.toBe('…');
    }
  });

  it('answers in the language the user wrote in', () => {
    expect(compose('привет, как дела')).toMatch(/[а-яё]/i);
    expect(compose('¿cómo estás?')).toMatch(/inténtalo/i);
    expect(compose('schöne grüße')).toMatch(/versuche/i);
    expect(compose('hello there')).toMatch(/try again/i);
  });

  it('defaults to English rather than the character language', () => {
    // Deliberate: this is a system message, not the character speaking.
    expect(compose('')).toMatch(/try again/i);
  });
});
