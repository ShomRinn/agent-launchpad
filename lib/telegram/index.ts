// Provider
export { TelegramProvider, useTelegram } from './provider';

// Auth
export { AuthProvider, useAuth } from './auth';

// API
export { apiClient, ApiError, type ApiResponse } from './api';

// Hooks
export {
  useHaptic,
  useBackButton,
  useMainButton,
  useViewport,
  useTheme,
  useShare,
  usePlatform,
} from './hooks';

// Session Management
export {
  useSessions,
  useSessionActivity,
  useTokenExpiry,
  getTokenTimeRemaining,
  isTokenExpired,
  type Session,
} from './session';

// Permissions
export {
  hasPermission,
  canViewRestrictedContent,
  isCreator,
  isVerifiedCreator,
  isPlus,
  canCreateMoreCharacters,
  canAccessCharacter,
  canEditCharacter,
  getDailyEnergyLimit,
  getMaxCharacters,
  type Permission,
} from './permissions';

// Types
export type {
  TelegramUser,
  TelegramTheme,
  TelegramViewport,
  TelegramContext,
  AuthState,
  AuthUser,
  LoginResponse,
} from './types';
