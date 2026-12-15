import { describe, expect, it, vi, beforeEach } from 'vitest';
import { httpFake } from '../fakes/http.js';
import * as storage from '../../src/utils/storage.js';
import { imageGenService } from '../../src/services/imagegen.service.js';
import { sendPhotoBytes } from '../../src/utils/telegram-bot.js';

/**
 * Nothing generated is stored any more.
 *
 * Generated images were uploaded to our own bucket with
 * CacheControl 'public, max-age=31536000, immutable' and handed to Telegram as
 * a URL — so the platform hosted every picture it produced, under a header
 * that makes a takedown unable to recall what is already cached. Telegram is
 * the only copy now, and there is nothing of ours to take down.
 */

const REPLICATE = 'https://api.replicate.com';

function stubReplicate(): void {
  httpFake.onJson(`${REPLICATE}/v1/predictions`, {
    id: 'pred_1',
    status: 'succeeded',
    output: ['https://replicate.test/out.webp'],
  });
  httpFake.onJson(`${REPLICATE}/v1/models/`, { latest_version: { id: 'ver_1' } });
  httpFake.on(
    'https://replicate.test/out.webp',
    () => new Response(new Uint8Array(PNG_BYTES), { headers: { 'content-type': 'image/png' } })
  );
}

// A one-pixel PNG: sharp has to be handed something it can actually decode.
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('generated photos are not stored', () => {
  beforeEach(() => {
    httpFake.reset();
  });

  it('never uploads the result to our own storage', async () => {
    const upload = vi.spyOn(storage, 'uploadFile');
    // CI has no Replicate token; the HTTP layer is faked, so only the guard needs it.
    vi.spyOn(imageGenService, 'isAvailable').mockReturnValue(true);
    stubReplicate();

    const result = await imageGenService.generate({
      characterId: 'char_1',
      scenePrompt: 'a portrait, standing in a garden',
      referenceImageUrl: 'https://cdn.test/avatar.png',
      isAgeRestricted: false,
      artStyle: null,
    });

    // generate used to end by calling persistImage, which built a
    // generated/{characterId} key and handed it to uploadFile.
    expect(upload).not.toHaveBeenCalled();
    expect(Buffer.isBuffer(result.image)).toBe(true);
    expect(result.image.length).toBeGreaterThan(0);
  });
});

describe('sendPhotoBytes', () => {
  beforeEach(() => {
    httpFake.reset();
  });

  it('posts the bytes as multipart with the spoiler flag as a string', async () => {
    httpFake.onJson('https://api.telegram.org/bot', { ok: true, result: { message_id: 1 } });

    await sendPhotoBytes('token', 42, PNG_BYTES, { has_spoiler: true, caption: 'hi' });

    const call = httpFake.callsTo('api.telegram.org').at(-1);
    expect(call).toBeDefined();

    const body = call!.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    // A JSON boolean here silently does nothing in multipart, which would
    // deliver every 18+ image unblurred.
    expect(body.get('has_spoiler')).toBe('true');
    expect(body.get('chat_id')).toBe('42');
    expect(body.get('caption')).toBe('hi');
    // No URL: the point of the change.
    expect(typeof body.get('photo')).not.toBe('string');
  });

  it('omits the spoiler flag entirely for a SFW character', async () => {
    httpFake.onJson('https://api.telegram.org/bot', { ok: true, result: { message_id: 1 } });

    await sendPhotoBytes('token', 42, PNG_BYTES, { has_spoiler: false });

    const body = httpFake.callsTo('api.telegram.org').at(-1)!.body as FormData;
    expect(body.get('has_spoiler')).toBeNull();
  });
});
