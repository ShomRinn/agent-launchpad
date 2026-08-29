import { describe, expect, it } from 'vitest';
import { parseInitData, validateInitData } from '../../src/utils/telegram.js';
import { signInitData, tamperHash } from '../helpers/initdata.js';

const MAIN_TOKEN = '111111:TEST-MAIN-BOT-TOKEN';
const OTHER_TOKEN = '222222:SOME-OTHER-BOT-TOKEN';

describe('validateInitData', () => {
  it('accepts data signed with the given token', () => {
    expect(validateInitData(signInitData(MAIN_TOKEN), MAIN_TOKEN)).toBe(true);
  });

  it('rejects data signed with a different token', () => {
    expect(validateInitData(signInitData(OTHER_TOKEN), MAIN_TOKEN)).toBe(false);
  });

  it('rejects a tampered hash', () => {
    expect(validateInitData(tamperHash(signInitData(MAIN_TOKEN)), MAIN_TOKEN)).toBe(false);
  });

  it('rejects initData with no hash at all', () => {
    const params = new URLSearchParams(signInitData(MAIN_TOKEN));
    params.delete('hash');
    expect(validateInitData(params.toString(), MAIN_TOKEN)).toBe(false);
  });

  it('rejects an added parameter that was not signed', () => {
    const params = new URLSearchParams(signInitData(MAIN_TOKEN));
    params.set('start_param', 'injected');
    expect(validateInitData(params.toString(), MAIN_TOKEN)).toBe(false);
  });

  it('rejects a removed parameter that was signed', () => {
    const signed = signInitData(MAIN_TOKEN, { query_id: 'AAF-query-id' });
    const params = new URLSearchParams(signed);
    params.delete('query_id');
    expect(validateInitData(params.toString(), MAIN_TOKEN)).toBe(false);
  });

  it('is order-independent — the check string is sorted, not positional', () => {
    const signed = new URLSearchParams(signInitData(MAIN_TOKEN, { query_id: 'AAF-query-id' }));
    const reordered = new URLSearchParams();
    for (const key of [...signed.keys()].reverse()) {
      reordered.set(key, signed.get(key) as string);
    }
    expect(validateInitData(reordered.toString(), MAIN_TOKEN)).toBe(true);
  });

  it('returns false rather than throwing on malformed input', () => {
    for (const junk of ['', 'not-init-data', '%%%', 'hash=']) {
      expect(validateInitData(junk, MAIN_TOKEN)).toBe(false);
    }
  });
});

describe('parseInitData', () => {
  it('extracts the user and auth_date', () => {
    const authDate = 1_800_000_000;
    const initData = signInitData(MAIN_TOKEN, {
      auth_date: authDate,
      user: { id: 777, first_name: 'Ada', username: 'ada' },
    });

    const parsed = parseInitData(initData);

    expect(parsed?.auth_date).toBe(authDate);
    expect(parsed?.user?.id).toBe(777);
    expect(parsed?.user?.username).toBe('ada');
  });
});
