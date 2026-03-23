'use client';

import { useCallback, useEffect } from 'react';
import { useTelegram } from './provider';

/**
 * Hook for haptic feedback
 */
export function useHaptic() {
  const { haptic } = useTelegram();

  return {
    /**
     * Light impact - for subtle UI interactions
     */
    light: useCallback(() => haptic.impactOccurred('light'), [haptic]),

    /**
     * Medium impact - for standard button presses
     */
    medium: useCallback(() => haptic.impactOccurred('medium'), [haptic]),

    /**
     * Heavy impact - for significant actions
     */
    heavy: useCallback(() => haptic.impactOccurred('heavy'), [haptic]),

    /**
     * Rigid impact - for errors or blocked actions
     */
    rigid: useCallback(() => haptic.impactOccurred('rigid'), [haptic]),

    /**
     * Soft impact - for gentle feedback
     */
    soft: useCallback(() => haptic.impactOccurred('soft'), [haptic]),

    /**
     * Success notification
     */
    success: useCallback(() => haptic.notificationOccurred('success'), [haptic]),

    /**
     * Error notification
     */
    error: useCallback(() => haptic.notificationOccurred('error'), [haptic]),

    /**
     * Warning notification
     */
    warning: useCallback(() => haptic.notificationOccurred('warning'), [haptic]),

    /**
     * Selection changed - for picker/slider changes
     */
    selection: useCallback(() => haptic.selectionChanged(), [haptic]),
  };
}

/**
 * Hook for back button management
 */
export function useBackButton(
  onBack?: () => void,
  options?: { show?: boolean }
) {
  const { showBackButton, hideBackButton, onBackButtonClick } = useTelegram();

  useEffect(() => {
    if (options?.show !== false && onBack) {
      showBackButton();
      const unsubscribe = onBackButtonClick(onBack);

      return () => {
        unsubscribe();
        hideBackButton();
      };
    }
  }, [onBack, options?.show, showBackButton, hideBackButton, onBackButtonClick]);
}

/**
 * Hook for main button management
 */
export function useMainButton(
  text: string,
  onClick: () => void | Promise<void>,
  options?: {
    show?: boolean;
    disabled?: boolean;
  }
) {
  const { showMainButton, hideMainButton, setMainButtonLoading } = useTelegram();

  useEffect(() => {
    if (options?.show !== false) {
      const handleClick = async () => {
        setMainButtonLoading(true);
        try {
          await onClick();
        } finally {
          setMainButtonLoading(false);
        }
      };

      showMainButton(text, handleClick);

      return () => {
        hideMainButton();
      };
    }
  }, [text, onClick, options?.show, showMainButton, hideMainButton, setMainButtonLoading]);
}

/**
 * Hook for viewport information
 */
export function useViewport() {
  const { viewport, safeAreaInsets, isExpanded, expand } = useTelegram();

  return {
    height: viewport?.height ?? window.innerHeight,
    width: viewport?.width ?? window.innerWidth,
    stableHeight: viewport?.stableHeight ?? window.innerHeight,
    isExpanded,
    expand,
    safeAreaInsets,
    // Computed safe area padding
    safeAreaStyle: {
      paddingTop: safeAreaInsets.top,
      paddingBottom: safeAreaInsets.bottom,
      paddingLeft: safeAreaInsets.left,
      paddingRight: safeAreaInsets.right,
    },
  };
}

/**
 * Hook for theme information
 */
export function useTheme() {
  const { theme, colorScheme } = useTelegram();

  return {
    colorScheme,
    isDark: colorScheme === 'dark',
    isLight: colorScheme === 'light',
    colors: theme
      ? {
          background: theme.backgroundColor,
          secondaryBackground: theme.secondaryBackgroundColor,
          text: theme.textColor,
          hint: theme.hintColor,
          link: theme.linkColor,
          button: theme.buttonColor,
          buttonText: theme.buttonTextColor,
          header: theme.headerBackgroundColor,
          accent: theme.accentTextColor,
          section: theme.sectionBackgroundColor,
          sectionHeader: theme.sectionHeaderTextColor,
          subtitle: theme.subtitleTextColor,
          destructive: theme.destructiveTextColor,
        }
      : null,
  };
}

/**
 * Hook for sharing functionality
 */
export function useShare() {
  const { shareUrl, openLink, openTelegramLink } = useTelegram();

  return {
    /**
     * Share a URL via Telegram
     */
    shareUrl,

    /**
     * Share a character
     */
    shareCharacter: useCallback(
      (characterId: string, characterName: string) => {
        const url = `${window.location.origin}/catalog/${characterId}`;
        shareUrl(url, `Check out ${characterName} on Agent Launchpad!`);
      },
      [shareUrl]
    ),

    /**
     * Open external link
     */
    openLink,

    /**
     * Open Telegram link (user profile, channel, etc.)
     */
    openTelegramLink,

    /**
     * Open character bot
     */
    openCharacterBot: useCallback(
      (botUsername: string) => {
        openTelegramLink(`https://t.me/${botUsername}`);
      },
      [openTelegramLink]
    ),
  };
}

/**
 * Hook for platform detection
 */
export function usePlatform() {
  const { platform, version, isReady } = useTelegram();

  return {
    platform,
    version,
    isReady,
    isTelegram: isReady && platform !== 'unknown',
    isIOS: platform === 'ios',
    isAndroid: platform === 'android',
    isDesktop: platform === 'tdesktop' || platform === 'macos',
    isWeb: platform === 'web' || platform === 'weba',
  };
}
