'use client';

import React, { Component, type ReactNode } from 'react';
import { AuthError } from './auth-error';

interface AuthBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface AuthBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Error boundary specifically for auth-related errors
 */
export class AuthBoundary extends Component<AuthBoundaryProps, AuthBoundaryState> {
  constructor(props: AuthBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): AuthBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[AuthBoundary] Error caught:', error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <AuthError
          title="Something went wrong"
          message={this.state.error?.message || 'An unexpected error occurred.'}
          onRetry={this.handleRetry}
        />
      );
    }

    return this.props.children;
  }
}
