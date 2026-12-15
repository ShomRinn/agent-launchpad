/**
 * Telegram Mini App Types
 */

export interface TelegramUser {
  id: number;
  firstName: string;
  lastName?: string;
  username?: string;
  languageCode?: string;
  isPremium?: boolean;
  photoUrl?: string;
  allowsWriteToPm?: boolean;
}

export interface TelegramTheme {
  colorScheme: 'light' | 'dark';
  backgroundColor: string;
  secondaryBackgroundColor: string;
  textColor: string;
  hintColor: string;
  linkColor: string;
  buttonColor: string;
  buttonTextColor: string;
  headerBackgroundColor: string;
  accentTextColor: string;
  sectionBackgroundColor: string;
  sectionHeaderTextColor: string;
  subtitleTextColor: string;
  destructiveTextColor: string;
}

export interface TelegramViewport {
  height: number;
  width: number;
  stableHeight: number;
  isExpanded: boolean;
}

export interface TelegramContext {
  // User data
  user: TelegramUser | null;
  initData: string | null;
  initDataUnsafe: Record<string, unknown> | null;

  // App state
  isReady: boolean;
  isExpanded: boolean;
  isOutsideTelegram: boolean;
  platform: string;
  version: string;

  // Theme
  theme: TelegramTheme | null;
  colorScheme: 'light' | 'dark';

  // Viewport
  viewport: TelegramViewport | null;
  safeAreaInsets: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };

  // Actions
  expand: () => void;
  close: () => void;
  showAlert: (message: string) => Promise<void>;
  showConfirm: (message: string) => Promise<boolean>;
  openLink: (url: string, options?: { tryInstantView?: boolean }) => void;
  openTelegramLink: (url: string) => void;
  shareUrl: (url: string, text?: string) => void;

  // Back button
  showBackButton: () => void;
  hideBackButton: () => void;
  onBackButtonClick: (callback: () => void) => () => void;

  // Main button
  showMainButton: (text: string, onClick: () => void) => void;
  hideMainButton: () => void;
  setMainButtonLoading: (loading: boolean) => void;

  // Payments
  openInvoice: (url: string) => Promise<'paid' | 'cancelled' | 'failed' | 'pending'>;

  // Haptic feedback
  haptic: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
}

export interface AuthState {
  isAuthenticated: boolean;
  isLoading: boolean;
  accessToken: string | null;
  user: AuthUser | null;
  error: string | null;
}

export interface AuthUser {
  id: string;
  telegramId: string;
  username: string | null;
  firstName: string;
  lastName: string | null;
  avatarUrl: string | null;
  languageCode: string;
  isPlus: boolean;
  plusExpiresAt: string | null;
  isCreator: boolean;
  creatorVerified: boolean;
  restrictedContentEnabled: boolean;
  /** When the user last answered the age question. Null means never asked. */
  ageDeclaredAt: string | null;
  createdAt: string;
  dailyEnergyUsed?: number;
  bonusEnergy?: number;
}

export interface LoginResponse {
  accessToken: string;
  user: AuthUser;
  isNewUser: boolean;
}
