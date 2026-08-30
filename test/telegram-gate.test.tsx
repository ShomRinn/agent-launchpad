import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

/**
 * Regression lock for the Open-in-Telegram wall.
 *
 * `retrieveLaunchParams` is strict: it throws on any launch context its parser
 * doesn't recognise. The provider treated that throw as "not in Telegram" and
 * returned early — so a user who WAS inside Telegram, on a client whose launch
 * params the SDK couldn't parse, got bounced to a screen telling them to open
 * the app in Telegram. The legacy `window.Telegram.WebApp` bridge was sitting
 * right there with valid initData, and the fallbacks further down the same
 * function already knew how to read it; the early return just never let them run.
 */

const sdk = {
  init: vi.fn(),
  retrieveLaunchParams: vi.fn(),
  miniApp: { ready: vi.fn(), isDark: () => true, isMounted: () => true, mount: vi.fn(), close: vi.fn() },
  themeParams: { isMounted: () => true, mount: vi.fn(), bindCssVars: () => () => {}, backgroundColor: () => '#000' },
  viewport: {
    isMounted: () => true,
    mount: vi.fn(),
    bindCssVars: () => () => {},
    height: () => 800,
    width: () => 400,
    stableHeight: () => 800,
    isExpanded: () => true,
    expand: vi.fn(),
    safeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  },
  backButton: { isMounted: () => true, mount: vi.fn(), hide: vi.fn(), show: vi.fn(), onClick: vi.fn() },
  mainButton: { isMounted: () => true, mount: vi.fn(), setParams: vi.fn(), onClick: vi.fn() },
  initData: {
    raw: () => null,
    user: () => null,
    startParam: () => null,
    queryId: () => null,
    authDate: () => null,
    hash: () => null,
  },
  postEvent: vi.fn(),
};

vi.mock('@telegram-apps/sdk-react', () => sdk);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function setBridge(webApp: any) {
  (window as unknown as { Telegram?: unknown }).Telegram = webApp ? { WebApp: webApp } : undefined;
}

const REAL_INIT_DATA =
  'user=%7B%22id%22%3A1956170809%2C%22first_name%22%3A%22Gosha%22%7D&auth_date=1788118596&hash=abc';

async function renderGate() {
  const { TelegramProvider, useTelegram } = await import('@/lib/telegram/provider');

  function Probe() {
    const { isReady, isOutsideTelegram, platform } = useTelegram();
    if (!isReady) return <span>pending</span>;
    return <span>{isOutsideTelegram ? 'outside' : `inside:${platform}`}</span>;
  }

  render(
    <TelegramProvider>
      <Probe />
    </TelegramProvider>
  );
}

describe('Telegram launch-context detection', () => {
  beforeEach(() => {
    vi.resetModules();
    window.location.hash = '';
    setBridge(undefined);
    sdk.retrieveLaunchParams.mockReset();
    sdk.init.mockReset();
  });

  it('stays inside the app when the SDK cannot parse launch params but the bridge has initData', async () => {
    sdk.retrieveLaunchParams.mockImplementation(() => {
      throw new Error('unable to retrieve launch parameters');
    });
    setBridge({ initData: REAL_INIT_DATA, platform: 'tdesktop', version: '8.0' });

    await renderGate();

    await waitFor(() => expect(screen.getByText(/inside|outside/)).toBeTruthy());
    // Platform comes from the bridge, since the SDK never produced any.
    expect(screen.getByText('inside:tdesktop')).toBeTruthy();
  });

  it('stays inside the app when only the URL hash carries the launch context', async () => {
    sdk.retrieveLaunchParams.mockImplementation(() => {
      throw new Error('unable to retrieve launch parameters');
    });
    window.location.hash = `#tgWebAppData=${encodeURIComponent(REAL_INIT_DATA)}&tgWebAppPlatform=android`;

    await renderGate();

    await waitFor(() => expect(screen.getByText(/inside|outside/)).toBeTruthy());
    expect(screen.getByText(/^inside:/)).toBeTruthy();
  });

  it('still shows the wall when there is no launch context anywhere', async () => {
    sdk.retrieveLaunchParams.mockImplementation(() => {
      throw new Error('unable to retrieve launch parameters');
    });

    await renderGate();

    await waitFor(() => expect(screen.getByText(/inside|outside/)).toBeTruthy());
    expect(screen.getByText('outside')).toBeTruthy();
  });

  it('shows the wall for a plain browser where the polyfill injected an empty bridge', async () => {
    // telegram-web-app.js defines window.Telegram.WebApp outside Telegram too;
    // an empty initData is the signal that we are not in a real launch.
    sdk.retrieveLaunchParams.mockImplementation(() => {
      throw new Error('unable to retrieve launch parameters');
    });
    setBridge({ initData: '', platform: 'unknown', version: '6.0' });

    await renderGate();

    await waitFor(() => expect(screen.getByText(/inside|outside/)).toBeTruthy());
    expect(screen.getByText('outside')).toBeTruthy();
  });

  it('prefers the SDK platform when the SDK does parse', async () => {
    sdk.retrieveLaunchParams.mockReturnValue({
      tgWebAppPlatform: 'ios',
      tgWebAppVersion: '8.0',
      tgWebAppData: undefined,
    });
    setBridge({ initData: REAL_INIT_DATA, platform: 'tdesktop', version: '8.0' });

    await renderGate();

    await waitFor(() => expect(screen.getByText(/inside|outside/)).toBeTruthy());
    expect(screen.getByText('inside:ios')).toBeTruthy();
  });
});
