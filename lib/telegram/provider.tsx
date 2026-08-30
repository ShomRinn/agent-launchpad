'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';
import {
  init,
  miniApp,
  themeParams,
  viewport,
  backButton,
  mainButton,
  initData,
  postEvent,
  retrieveLaunchParams,
} from '@telegram-apps/sdk-react';
import { readStartParamFromUrl } from './start-param';
import type {
  TelegramContext,
  TelegramUser,
  TelegramTheme,
  TelegramViewport,
} from './types';

// Default context value
const defaultContext: TelegramContext = {
  user: null,
  initData: null,
  initDataUnsafe: null,
  isReady: false,
  isExpanded: false,
  isOutsideTelegram: false,
  platform: 'unknown',
  version: '0.0',
  theme: null,
  colorScheme: 'dark',
  viewport: null,
  safeAreaInsets: { top: 0, bottom: 0, left: 0, right: 0 },
  expand: () => {},
  close: () => {},
  showAlert: async () => {},
  showConfirm: async () => false,
  openLink: () => {},
  openTelegramLink: () => {},
  shareUrl: () => {},
  openInvoice: async () => 'failed' as const,
  showBackButton: () => {},
  hideBackButton: () => {},
  onBackButtonClick: () => () => {},
  showMainButton: () => {},
  hideMainButton: () => {},
  setMainButtonLoading: () => {},
  haptic: {
    impactOccurred: () => {},
    notificationOccurred: () => {},
    selectionChanged: () => {},
  },
};

const TelegramContext = createContext<TelegramContext>(defaultContext);

export function useTelegram(): TelegramContext {
  return useContext(TelegramContext);
}

interface TelegramProviderProps {
  children: ReactNode;
  debug?: boolean;
}

export function TelegramProvider({
  children,
  debug = false,
}: TelegramProviderProps) {
  const [isReady, setIsReady] = useState(false);
  const [isOutsideTelegram, setIsOutsideTelegram] = useState(false);
  const [user, setUser] = useState<TelegramUser | null>(null);
  const [rawInitData, setRawInitData] = useState<string | null>(null);
  const [initDataUnsafe, setInitDataUnsafe] = useState<Record<string, unknown> | null>(null);
  const [platform, setPlatform] = useState('unknown');
  const [version, setVersion] = useState('0.0');
  const [theme, setTheme] = useState<TelegramTheme | null>(null);
  const [colorScheme, setColorScheme] = useState<'light' | 'dark'>('dark');
  const [viewportState, setViewportState] = useState<TelegramViewport | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [safeAreaInsets, setSafeAreaInsets] = useState({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  });

  // Initialize Telegram Mini App SDK
  useEffect(() => {
    let cleanupRef: (() => void) | undefined;

    const initTelegram = async () => {
      try {
        // Check if we're in Telegram environment
        if (typeof window === 'undefined') return;

        // Pre-check: do we have a usable Telegram launch context?
        // The telegram-web-app.js script injects window.Telegram.WebApp even
        // OUTSIDE Telegram (it's a client polyfill), so the bridge object's
        // mere existence is not a reliable signal — initData has to be present.
        const webApp = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp;
        const hasInitData = !!(webApp?.initData && webApp.initData.length > 0);
        const hasHashParams = window.location.hash.includes('tgWebApp');
        const hasSearchParams = window.location.search.includes('tgWebApp');
        if (!hasInitData && !hasHashParams && !hasSearchParams) {
          setIsOutsideTelegram(true);
          setIsReady(true);
          return;
        }

        // Initialize the SDK — guard separately so any throw stays inside
        // this function and doesn't surface as an unhandled error overlay.
        try {
          init();
        } catch (e) {
          if (debug) console.warn('[Telegram] init() threw:', e);
        }

        // Get launch params — also guarded; the SDK throws a verbose error
        // when launch params can't be parsed, which Next.js dev would surface.
        let launchParams: ReturnType<typeof retrieveLaunchParams> | null = null;
        try {
          launchParams = retrieveLaunchParams(true);
        } catch (e) {
          if (debug) console.warn('[Telegram] retrieveLaunchParams() threw:', e);
        }
        // A throw here used to mean "not in Telegram", which showed the
        // Open-in-Telegram wall to people who were already inside Telegram.
        // The SDK's parser is strict about launch contexts it doesn't
        // recognise, but the legacy `window.Telegram.WebApp` bridge and the
        // URL hash still carry that context — the fallbacks further down
        // already read both. Give up only when no source has initData at all.
        const bridge = (window as unknown as {
          Telegram?: { WebApp?: { initData?: string; platform?: string; version?: string } };
        }).Telegram?.WebApp;
        let hashHasData = false;
        try {
          hashHasData = !!new URLSearchParams(window.location.hash.slice(1)).get('tgWebAppData');
        } catch { /* malformed hash — treated as absent */ }

        if (!launchParams && !bridge?.initData && !hashHasData) {
          setIsOutsideTelegram(true);
          setIsReady(true);
          return;
        }

        if (debug) {
          console.log('[Telegram] Launch params:', launchParams ?? '(SDK parse failed — using bridge)');
        }

        // Set platform and version
        setPlatform(launchParams?.tgWebAppPlatform || bridge?.platform || 'unknown');
        setVersion(launchParams?.tgWebAppVersion || bridge?.version || '0.0');

        // Get init data — try multiple sources in order
        let rawInitDataStr = initData.raw() || null;

        // Fallback 1: classic window.Telegram.WebApp.initData
        if (!rawInitDataStr) {
          try {
            const webApp = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp;
            if (webApp?.initData) {
              rawInitDataStr = webApp.initData;
              if (debug) console.log('[Telegram] Recovered initData from WebApp bridge');
            }
          } catch { /* ignore */ }
        }

        // Fallback 2: URL hash tgWebAppData param
        if (!rawInitDataStr) {
          try {
            const hashParams = new URLSearchParams(window.location.hash.slice(1));
            const fromHash = hashParams.get('tgWebAppData');
            if (fromHash) {
              rawInitDataStr = fromHash;
              if (debug) console.log('[Telegram] Recovered initData from hash');
            }
          } catch (e) {
            console.warn('[Telegram] Hash parsing failed:', e);
          }
        }

        if (rawInitDataStr) {
          setRawInitData(rawInitDataStr);

          // Try SDK user first, fall back to manual parsing
          let userData = initData.user?.() || null;

          if (!userData) {
            try {
              const dataParams = new URLSearchParams(rawInitDataStr);
              const userJson = dataParams.get('user');
              if (userJson) {
                userData = JSON.parse(decodeURIComponent(userJson));
              }
            } catch (e) {
              console.warn('[Telegram] Manual user parsing failed:', e);
            }
          }

          if (userData) {
            setUser({
              id: userData.id,
              firstName: userData.first_name,
              lastName: userData.last_name,
              username: userData.username,
              languageCode: userData.language_code,
              isPremium: userData.is_premium,
              photoUrl: userData.photo_url,
              allowsWriteToPm: userData.allows_write_to_pm,
            });
          }

          // startParam gets the same treatment as user above: the SDK signal is
          // not reliably populated, so fall back to the raw initData and then to
          // the query string. Telegram delivers a startapp payload BOTH as
          // `start_param` inside tgWebAppData and as a `tgWebAppStartParam`
          // query parameter — verified against a real launch.
          let startParamValue: string | null = initData.startParam?.() ?? null;

          if (!startParamValue) {
            try {
              startParamValue = new URLSearchParams(rawInitDataStr).get('start_param');
            } catch { /* ignore */ }
          }

          if (!startParamValue) {
            startParamValue = readStartParamFromUrl();
          }

          if (debug) {
            console.log('[Telegram] startParam resolved to:', startParamValue);
          }

          setInitDataUnsafe({
            user: userData,
            queryId: initData.queryId?.() ?? null,
            authDate: initData.authDate?.() ?? null,
            hash: initData.hash?.() ?? null,
            startParam: startParamValue,
          });
        }

        // Set theme
        updateTheme();

        // Mount SDK components — wrap each in try-catch to handle
        // React strict mode double-invoking effects (concurrent mount calls).
        // mount() can be async, so we await + catch both sync and async errors.
        const safeMountAndBind = async (
          component: { isMounted: () => boolean; mount: () => void | Promise<void> },
          bindCssVars?: () => (() => void),
        ): Promise<(() => void) | undefined> => {
          try {
            if (!component.isMounted()) await component.mount();
          } catch { /* already mounting / mounted — safe to ignore */ }
          try {
            return bindCssVars?.();
          } catch { return undefined; }
        };

        const unsubscribeTheme = await safeMountAndBind(themeParams, () => themeParams.bindCssVars());
        await safeMountAndBind(viewport, () => viewport.bindCssVars());
        updateViewport();
        await safeMountAndBind(miniApp);
        miniApp.ready();
        setIsReady(true);

        // Expand by default
        try {
          if (!viewport.isExpanded()) {
            viewport.expand();
          }
          setIsExpanded(viewport.isExpanded());
        } catch (e) {
          console.warn('[Telegram] viewport expand failed:', e);
        }

        // Setup safe area
        try {
          const safeArea = viewport.safeAreaInsets();
          if (safeArea) {
            setSafeAreaInsets({
              top: safeArea.top,
              bottom: safeArea.bottom,
              left: safeArea.left,
              right: safeArea.right,
            });
          }
        } catch (e) {
          console.warn('[Telegram] safeAreaInsets failed:', e);
        }

        if (debug) {
          console.log('[Telegram] SDK initialized successfully');
        }

        cleanupRef = () => {
          unsubscribeTheme?.();
        };
      } catch (error) {
        console.error('[Telegram] Failed to initialize SDK:', error);

        // Try to extract initData even if SDK init failed
        let recoveredData: string | null = null;

        // Try classic WebApp bridge first
        try {
          const webApp = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp;
          if (webApp?.initData) recoveredData = webApp.initData;
        } catch { /* ignore */ }

        // Then URL hash
        if (!recoveredData) {
          try {
            const hashParams = new URLSearchParams(window.location.hash.slice(1));
            recoveredData = hashParams.get('tgWebAppData');
          } catch (e) {
            console.warn('[Telegram] Could not recover initData from URL:', e);
          }
        }

        if (recoveredData) {
          setRawInitData(recoveredData);
          try {
            const dataParams = new URLSearchParams(recoveredData);
            const userJson = dataParams.get('user');
            if (userJson) {
              const userData = JSON.parse(decodeURIComponent(userJson));
              setUser({
                id: userData.id,
                firstName: userData.first_name,
                lastName: userData.last_name,
                username: userData.username,
                languageCode: userData.language_code,
                isPremium: userData.is_premium,
                photoUrl: userData.photo_url,
                allowsWriteToPm: userData.allows_write_to_pm,
              });
            }
          } catch { /* ignore parse errors */ }
          console.log('[Telegram] Recovered initData after SDK failure');
        } else {
          setIsOutsideTelegram(true);
        }

        // Still mark as ready for development outside Telegram
        setIsReady(true);
      }
    };

    initTelegram();

    return () => {
      cleanupRef?.();
    };
  }, [debug]);

  const updateTheme = useCallback(() => {
    try {
      const params = themeParams.state();
      if (params) {
        setTheme({
          colorScheme: miniApp.isDark() ? 'dark' : 'light',
          backgroundColor: params.bgColor || '#ffffff',
          secondaryBackgroundColor: params.secondaryBgColor || '#f0f0f0',
          textColor: params.textColor || '#000000',
          hintColor: params.hintColor || '#999999',
          linkColor: params.linkColor || '#2481cc',
          buttonColor: params.buttonColor || '#2481cc',
          buttonTextColor: params.buttonTextColor || '#ffffff',
          headerBackgroundColor: params.headerBgColor || '#ffffff',
          accentTextColor: params.accentTextColor || '#2481cc',
          sectionBackgroundColor: params.sectionBgColor || '#ffffff',
          sectionHeaderTextColor: params.sectionHeaderTextColor || '#999999',
          subtitleTextColor: params.subtitleTextColor || '#999999',
          destructiveTextColor: params.destructiveTextColor || '#ff3b30',
        });
        setColorScheme(miniApp.isDark() ? 'dark' : 'light');
      }
    } catch (error) {
      console.error('[Telegram] Failed to update theme:', error);
    }
  }, []);

  const updateViewport = useCallback(() => {
    try {
      setViewportState({
        height: viewport.height(),
        width: viewport.width(),
        stableHeight: viewport.stableHeight(),
        isExpanded: viewport.isExpanded(),
      });
      setIsExpanded(viewport.isExpanded());
    } catch (error) {
      console.error('[Telegram] Failed to update viewport:', error);
    }
  }, []);

  // Actions
  const expand = useCallback(() => {
    try {
      viewport.expand();
      setIsExpanded(true);
    } catch (error) {
      console.error('[Telegram] Failed to expand:', error);
    }
  }, []);

  const close = useCallback(() => {
    try {
      miniApp.close();
    } catch (error) {
      console.error('[Telegram] Failed to close:', error);
    }
  }, []);

  const showAlert = useCallback(async (message: string) => {
    try {
      // Use window.Telegram.WebApp for popup support
      const WebApp = (window as unknown as { Telegram?: { WebApp?: { showAlert: (message: string, callback?: () => void) => void } } }).Telegram?.WebApp;
      if (WebApp?.showAlert) {
        return new Promise<void>((resolve) => {
          WebApp.showAlert(message, () => resolve());
        });
      }
      window.alert(message);
    } catch (error) {
      console.error('[Telegram] Failed to show alert:', error);
      window.alert(message);
    }
  }, []);

  const showConfirm = useCallback(async (message: string): Promise<boolean> => {
    try {
      // Use window.Telegram.WebApp for popup support
      const WebApp = (window as unknown as { Telegram?: { WebApp?: { showConfirm: (message: string, callback?: (confirmed: boolean) => void) => void } } }).Telegram?.WebApp;
      if (WebApp?.showConfirm) {
        return new Promise<boolean>((resolve) => {
          WebApp.showConfirm(message, (confirmed) => resolve(confirmed));
        });
      }
      return window.confirm(message);
    } catch (error) {
      console.error('[Telegram] Failed to show confirm:', error);
      return window.confirm(message);
    }
  }, []);

  const openLink = useCallback(
    (url: string, options?: { tryInstantView?: boolean }) => {
      try {
        postEvent('web_app_open_link', {
          url,
          try_instant_view: options?.tryInstantView,
        });
      } catch (error) {
        console.error('[Telegram] Failed to open link:', error);
        window.open(url, '_blank');
      }
    },
    []
  );

  const openTelegramLink = useCallback((url: string) => {
    // Telegram's `web_app_open_tg_link` expects `path_full` to be the part
    // AFTER `t.me`, with a leading slash. Passing the whole URL silently fails
    // and the host falls back to opening it in an external browser tab.
    const pathFull = url
      .replace(/^https?:\/\/(?:t\.me|telegram\.me)/i, '')
      .replace(/^([^/])/, '/$1');
    try {
      postEvent('web_app_open_tg_link', { path_full: pathFull });
    } catch (error) {
      console.error('[Telegram] Failed to open Telegram link:', error);
      try { window.open(url, '_blank'); } catch { /* ignore */ }
    }
  }, []);

  const shareUrl = useCallback((url: string, text?: string) => {
    try {
      // Telegram's /share/url already renders the `url` param on a line of
      // its own — DON'T append the URL to `text` or it shows up twice.
      const params = new URLSearchParams({ url });
      if (text) params.set('text', text);
      postEvent('web_app_open_tg_link', {
        path_full: `/share/url?${params.toString()}`,
      });
    } catch (error) {
      console.error('[Telegram] Failed to share URL:', error);
    }
  }, []);

  // Payments
  const openInvoice = useCallback(
    async (url: string): Promise<'paid' | 'cancelled' | 'failed' | 'pending'> => {
      try {
        const WebApp = (
          window as unknown as {
            Telegram?: {
              WebApp?: {
                openInvoice: (
                  url: string,
                  callback: (status: string) => void,
                ) => void;
              };
            };
          }
        ).Telegram?.WebApp;

        if (WebApp?.openInvoice) {
          return new Promise((resolve) => {
            WebApp.openInvoice(url, (status) => {
              resolve(status as 'paid' | 'cancelled' | 'failed' | 'pending');
            });
          });
        }

        // Fallback for older clients without WebApp.openInvoice — keep the
        // user inside Telegram by routing through web_app_open_tg_link
        // instead of dumping them into a browser tab.
        const pathFull = url
          .replace(/^https?:\/\/(?:t\.me|telegram\.me)/i, '')
          .replace(/^([^/])/, '/$1');
        try {
          postEvent('web_app_open_tg_link', { path_full: pathFull });
        } catch {
          window.open(url, '_blank');
        }
        return 'cancelled';
      } catch (error) {
        console.error('[Telegram] Failed to open invoice:', error);
        return 'failed';
      }
    },
    [],
  );

  // Back button
  const showBackButton = useCallback(() => {
    try {
      backButton.mount();
      backButton.show();
    } catch (error) {
      console.error('[Telegram] Failed to show back button:', error);
    }
  }, []);

  const hideBackButton = useCallback(() => {
    try {
      backButton.hide();
    } catch (error) {
      console.error('[Telegram] Failed to hide back button:', error);
    }
  }, []);

  const onBackButtonClick = useCallback((callback: () => void) => {
    try {
      const off = backButton.onClick(callback);
      return off;
    } catch (error) {
      console.error('[Telegram] Failed to set back button handler:', error);
      return () => {};
    }
  }, []);

  // Main button
  const showMainButton = useCallback((text: string, onClick: () => void) => {
    try {
      mainButton.mount();
      mainButton.setParams({
        text,
        isVisible: true,
        isEnabled: true,
      });
      mainButton.onClick(onClick);
    } catch (error) {
      console.error('[Telegram] Failed to show main button:', error);
    }
  }, []);

  const hideMainButton = useCallback(() => {
    try {
      mainButton.setParams({ isVisible: false });
    } catch (error) {
      console.error('[Telegram] Failed to hide main button:', error);
    }
  }, []);

  const setMainButtonLoading = useCallback((loading: boolean) => {
    try {
      mainButton.setParams({
        isLoaderVisible: loading,
        isEnabled: !loading,
      });
    } catch (error) {
      console.error('[Telegram] Failed to set main button loading:', error);
    }
  }, []);

  // Haptic feedback
  const haptic = useMemo(
    () => ({
      impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => {
        try {
          postEvent('web_app_trigger_haptic_feedback', {
            type: 'impact',
            impact_style: style,
          });
        } catch (error) {
          console.error('[Telegram] Failed to trigger haptic:', error);
        }
      },
      notificationOccurred: (type: 'error' | 'success' | 'warning') => {
        try {
          postEvent('web_app_trigger_haptic_feedback', {
            type: 'notification',
            notification_type: type,
          });
        } catch (error) {
          console.error('[Telegram] Failed to trigger haptic:', error);
        }
      },
      selectionChanged: () => {
        try {
          postEvent('web_app_trigger_haptic_feedback', {
            type: 'selection_change',
          });
        } catch (error) {
          console.error('[Telegram] Failed to trigger haptic:', error);
        }
      },
    }),
    []
  );

  const value = useMemo<TelegramContext>(
    () => ({
      user,
      initData: rawInitData,
      initDataUnsafe,
      isReady,
      isExpanded,
      isOutsideTelegram,
      platform,
      version,
      theme,
      colorScheme,
      viewport: viewportState,
      safeAreaInsets,
      expand,
      close,
      showAlert,
      showConfirm,
      openLink,
      openTelegramLink,
      shareUrl,
      openInvoice,
      showBackButton,
      hideBackButton,
      onBackButtonClick,
      showMainButton,
      hideMainButton,
      setMainButtonLoading,
      haptic,
    }),
    [
      user,
      rawInitData,
      initDataUnsafe,
      isReady,
      isExpanded,
      isOutsideTelegram,
      platform,
      version,
      theme,
      colorScheme,
      viewportState,
      safeAreaInsets,
      expand,
      close,
      showAlert,
      showConfirm,
      openLink,
      openTelegramLink,
      shareUrl,
      openInvoice,
      showBackButton,
      hideBackButton,
      onBackButtonClick,
      showMainButton,
      hideMainButton,
      setMainButtonLoading,
      haptic,
    ]
  );

  return (
    <TelegramContext.Provider value={value}>
      {children}
    </TelegramContext.Provider>
  );
}
