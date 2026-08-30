/**
 * API Client for Backend Communication
 * With automatic token refresh and error handling
 */

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number
  ) {
    super(message);
    this.name = 'ApiError';
  }

  isUnauthorized(): boolean {
    return this.statusCode === 401;
  }

  isTokenExpired(): boolean {
    return this.code === 'TOKEN_EXPIRED' || this.code === 'INVALID_TOKEN';
  }

  isForbidden(): boolean {
    return this.statusCode === 403;
  }

  isNotFound(): boolean {
    return this.statusCode === 404;
  }

  isRateLimited(): boolean {
    return this.statusCode === 429;
  }
}

type TokenRefreshCallback = () => Promise<string | null>;
type LogoutCallback = () => void;
type ActivityCallback = () => void;

class ApiClient {
  private accessToken: string | null = null;
  private refreshCallback: TokenRefreshCallback | null = null;
  private logoutCallback: LogoutCallback | null = null;
  private activityCallback: ActivityCallback | null = null;
  private isRefreshing = false;
  private refreshPromise: Promise<string | null> | null = null;
  private requestQueue: Array<{
    resolve: (token: string | null) => void;
    reject: (error: Error) => void;
  }> = [];

  /**
   * Set the access token
   */
  setAccessToken(token: string | null) {
    this.accessToken = token;
  }

  /**
   * Get the current access token
   */
  getAccessToken(): string | null {
    return this.accessToken;
  }

  /**
   * Set callback for token refresh
   */
  setRefreshCallback(callback: TokenRefreshCallback) {
    this.refreshCallback = callback;
  }

  /**
   * Set callback for logout (called when refresh fails)
   */
  setLogoutCallback(callback: LogoutCallback) {
    this.logoutCallback = callback;
  }

  /**
   * Set callback for activity tracking
   */
  setActivityCallback(callback: ActivityCallback) {
    this.activityCallback = callback;
  }

  /**
   * Attempt to refresh the token
   */
  private async refreshToken(): Promise<string | null> {
    if (!this.refreshCallback) {
      return null;
    }

    // If already refreshing, wait for that to complete
    if (this.isRefreshing && this.refreshPromise) {
      return this.refreshPromise;
    }

    this.isRefreshing = true;
    this.refreshPromise = this.refreshCallback();

    try {
      const newToken = await this.refreshPromise;

      // Process queued requests
      this.requestQueue.forEach(({ resolve }) => resolve(newToken));
      this.requestQueue = [];

      return newToken;
    } catch (error) {
      // Process queued requests with error
      this.requestQueue.forEach(({ reject }) =>
        reject(error instanceof Error ? error : new Error('Token refresh failed'))
      );
      this.requestQueue = [];

      // Trigger logout on refresh failure
      if (this.logoutCallback) {
        this.logoutCallback();
      }

      return null;
    } finally {
      this.isRefreshing = false;
      this.refreshPromise = null;
    }
  }

  /**
   * Wait for token refresh if in progress
   */
  private waitForRefresh(): Promise<string | null> {
    return new Promise((resolve, reject) => {
      this.requestQueue.push({ resolve, reject });
    });
  }

  /**
   * Make an HTTP request
   */
  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    retry = true,
    /**
     * Set for the refresh call itself. Without it the refresh request queues
     * behind the refresh it IS, and the queue is only drained once that
     * promise settles — a deadlock with no timeout, triggered by any 401
     * carrying TOKEN_EXPIRED.
     */
    isRefreshRequest = false
  ): Promise<ApiResponse<T>> {
    // Wait for any in-progress refresh
    if (this.isRefreshing && !isRefreshRequest) {
      await this.waitForRefresh();
    }

    const url = `${API_BASE_URL}${endpoint}`;

    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      ...options.headers,
    };

    if (this.accessToken) {
      (headers as Record<string, string>)['Authorization'] = `Bearer ${this.accessToken}`;
    }

    // Track activity
    if (this.activityCallback) {
      this.activityCallback();
    }

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      });

      // Parse defensively: a proxy or gateway can return an HTML error page,
      // and throwing here would discard the status and surface a JSON syntax
      // message as a NETWORK_ERROR with status 0.
      let data: ApiResponse<T> & { error?: { code?: string; message?: string } };
      try {
        data = await response.json();
      } catch {
        data = {} as typeof data;
      }

      if (!response.ok) {
        const error = new ApiError(
          data.error?.message || 'Request failed',
          data.error?.code || 'UNKNOWN_ERROR',
          response.status
        );

        // Handle token expiration
        if (error.isTokenExpired() && retry && this.refreshCallback) {
          const newToken = await this.refreshToken();

          if (newToken) {
            // Retry the request with new token
            return this.request<T>(endpoint, options, false, isRefreshRequest);
          }
        }

        throw error;
      }

      return data as ApiResponse<T>;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }

      throw new ApiError(
        error instanceof Error ? error.message : 'Network error',
        'NETWORK_ERROR',
        0
      );
    }
  }

  /**
   * GET request
   */
  async get<T>(endpoint: string, params?: Record<string, string | number | boolean | undefined>): Promise<ApiResponse<T>> {
    let url = endpoint;
    if (params) {
      const searchParams = new URLSearchParams();
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          searchParams.append(key, String(value));
        }
      });
      const queryString = searchParams.toString();
      if (queryString) {
        url = `${endpoint}?${queryString}`;
      }
    }
    return this.request<T>(url, { method: 'GET' });
  }

  /**
   * POST request
   */
  async post<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  /**
   * PUT request
   */
  async put<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  /**
   * PATCH request
   */
  async patch<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  /**
   * DELETE request
   */
  async delete<T>(endpoint: string): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { method: 'DELETE' });
  }

  /**
   * POST the token-refresh call itself.
   *
   * Use this ONLY from the refresh callback. It bypasses the in-progress
   * refresh queue — a normal post() from inside that callback would wait on
   * the refresh it is performing and never resolve.
   */
  async postRefresh<T>(endpoint: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>(
      endpoint,
      { method: 'POST', body: body ? JSON.stringify(body) : undefined },
      false,
      true
    );
  }
}

export const apiClient = new ApiClient();
