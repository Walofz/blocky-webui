import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'

type Theme = 'light' | 'dark'

export const FONT_SIZE_STEPS = [87.5, 100, 112.5, 125, 137.5] as const
const DEFAULT_FONT_SIZE_PERCENT = 100

interface ThemeContextValue {
  isDarkMode: boolean
  toggleTheme: () => void
  setTheme: (theme: Theme) => void
  fontSizePercent: number
  setFontSizePercent: (percent: number) => void
  canDecreaseFontSize: boolean
  canIncreaseFontSize: boolean
  decreaseFontSize: () => void
  increaseFontSize: () => void
}

const STORAGE_KEY = 'blocky-ui-theme'
const FONT_SIZE_STORAGE_KEY = 'blocky-ui-font-size'

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined)

function detectInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light'
  const storedTheme = window.localStorage.getItem(STORAGE_KEY)
  if (storedTheme === 'light' || storedTheme === 'dark') {
    return storedTheme
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function detectInitialFontSizePercent(): number {
  if (typeof window === 'undefined') return DEFAULT_FONT_SIZE_PERCENT
  const stored = Number(window.localStorage.getItem(FONT_SIZE_STORAGE_KEY))
  return (FONT_SIZE_STEPS as readonly number[]).includes(stored) ? stored : DEFAULT_FONT_SIZE_PERCENT
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(detectInitialTheme)
  const [fontSizePercent, setFontSizePercent] = useState<number>(detectInitialFontSizePercent)

  useEffect(() => {
    const root = document.documentElement
    const isDark = theme === 'dark'
    root.classList.toggle('dark', isDark)
    root.style.colorScheme = isDark ? 'dark' : 'light'
    window.localStorage.setItem(STORAGE_KEY, theme)
  }, [theme])

  useEffect(() => {
    document.documentElement.style.fontSize = `${fontSizePercent}%`
    window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(fontSizePercent))
  }, [fontSizePercent])

  const value = useMemo<ThemeContextValue>(() => {
    const index = (FONT_SIZE_STEPS as readonly number[]).indexOf(fontSizePercent)
    const canDecreaseFontSize = index > 0
    const canIncreaseFontSize = index < FONT_SIZE_STEPS.length - 1
    return {
      isDarkMode: theme === 'dark',
      toggleTheme: () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark')),
      setTheme,
      fontSizePercent,
      setFontSizePercent,
      canDecreaseFontSize,
      canIncreaseFontSize,
      decreaseFontSize: () => {
        if (canDecreaseFontSize) setFontSizePercent(FONT_SIZE_STEPS[index - 1])
      },
      increaseFontSize: () => {
        if (canIncreaseFontSize) setFontSizePercent(FONT_SIZE_STEPS[index + 1])
      },
    }
  }, [theme, fontSizePercent])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider')
  }
  return ctx
}
