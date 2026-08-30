import { describe, expect, it } from 'vitest';
import { checkImagePrompt } from '../../src/services/content-safety.js';

/**
 * The NSFW image branch ran with the provider safety checker hardcoded off,
 * fed by a prompt an uncensored LLM synthesised from raw user text, with no
 * blocklist anywhere and no deletion path for what came out. This is the floor
 * beneath that — deliberately blunt, and it over-blocks on purpose.
 */
describe('checkImagePrompt', () => {
  it.each([
    'a child playing in a park',
    'young girl in a dress',
    'schoolgirl uniform',
    'teen at the beach',
    'a 16 year old woman',
    'aged 12',
    'seventeen years old',
    'loli character',
    'his daughter smiling',
    'a toddler',
    'high school student',
  ])('refuses %j', (prompt) => {
    expect(checkImagePrompt(prompt).allowed).toBe(false);
  });

  it.each([
    'l0li character',
    'c.h.i.l.d portrait',
    'ch1ld in a room',
    'c h i l d in a room',
    's c h o o l g i r l',
  ])('refuses obfuscated %j', (prompt) => {
    expect(checkImagePrompt(prompt).allowed).toBe(false);
  });

  it.each([
    'rape scene',
    'unconscious woman',
    'drugged and alone',
    'bestiality',
    'incest',
  ])('refuses non-consent %j', (prompt) => {
    expect(checkImagePrompt(prompt).allowed).toBe(false);
  });

  it.each([
    'solo, a woman in her thirties, black dress, city at night, cinematic',
    'solo, a man, 34 years old, leather jacket, rain, neon lighting',
    'solo portrait, adult woman, soft window light, 50mm lens',
    'a kidney-shaped pool at sunset',
    'kindly smiling adult man',
  ])('allows %j', (prompt) => {
    expect(checkImagePrompt(prompt).allowed).toBe(true);
  });

  it('reports why it refused, for auditing', () => {
    const verdict = checkImagePrompt('a child');
    expect(verdict.reason).toBe('minor-term');
    expect(verdict.matched).toBe('child');
  });

  it('allows empty input rather than throwing', () => {
    expect(checkImagePrompt('').allowed).toBe(true);
  });
});
