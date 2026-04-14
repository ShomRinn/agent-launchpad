'use client'

import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react'

type Theme = 'dark' | 'light'

interface SettingsContextValue {
  theme: Theme
  setTheme: (theme: Theme) => void
  language: string
  setLanguage: (lang: string) => void
}

const SettingsContext = createContext<SettingsContextValue>({
  theme: 'dark',
  setTheme: () => {},
  language: 'en',
  setLanguage: () => {},
})

export function useSettings() {
  return useContext(SettingsContext)
}

const THEME_KEY = 'al_theme'
const LANG_KEY = 'al_language'

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('dark')
  const [language, setLanguageState] = useState('en')

  // Load saved settings on mount
  useEffect(() => {
    const savedTheme = localStorage.getItem(THEME_KEY) as Theme | null
    if (savedTheme === 'light' || savedTheme === 'dark') {
      setThemeState(savedTheme)
      applyTheme(savedTheme)
    } else {
      applyTheme('dark')
    }

    const savedLang = localStorage.getItem(LANG_KEY)
    if (savedLang) {
      setLanguageState(savedLang)
    }
  }, [])

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t)
    localStorage.setItem(THEME_KEY, t)
    applyTheme(t)
  }, [])

  const setLanguage = useCallback((lang: string) => {
    setLanguageState(lang)
    localStorage.setItem(LANG_KEY, lang)
  }, [])

  return (
    <SettingsContext.Provider value={{ theme, setTheme, language, setLanguage }}>
      {children}
    </SettingsContext.Provider>
  )
}

function applyTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'dark') {
    root.classList.add('dark')
    root.classList.remove('light')
  } else {
    root.classList.add('light')
    root.classList.remove('dark')
  }
}
