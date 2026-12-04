/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';

const ThemeContext = createContext();

export const PUBLIC_THEME_STORAGE_KEY = 'darkMode';
export const LMS_THEME_STORAGE_KEY = 'csca_lms_dark_mode';

export const isLmsThemePath = (pathname = '') => (
  pathname === '/lms'
  || pathname.startsWith('/lms/')
  || pathname === '/admin'
  || pathname.startsWith('/admin/')
  || pathname.startsWith('/video-courses/')
);

const getInitialPublicTheme = () => {
  try {
    const storedTheme = localStorage.getItem(PUBLIC_THEME_STORAGE_KEY);
    if (storedTheme !== null) return storedTheme === 'true';
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  } catch {
    // ignore storage errors
  }
  return false;
};

// LMS (Student / Teacher / Admin workspace) defaults to Dark Mode unless user explicitly toggled Light Mode.
const getInitialLmsTheme = () => {
  try {
    const storedLmsTheme = localStorage.getItem(LMS_THEME_STORAGE_KEY);
    if (storedLmsTheme !== null) return storedLmsTheme === 'true';
  } catch {
    // ignore storage errors
  }
  return true;
};

export const ThemeProvider = ({ children }) => {
  const location = useLocation();
  const inLms = isLmsThemePath(location.pathname);

  const [publicDarkMode, setPublicDarkMode] = useState(getInitialPublicTheme);
  const [lmsDarkMode, setLmsDarkMode] = useState(getInitialLmsTheme);

  const isDarkMode = inLms ? lmsDarkMode : publicDarkMode;

  useLayoutEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e) => {
      try {
        if (localStorage.getItem(PUBLIC_THEME_STORAGE_KEY) === null) {
          setPublicDarkMode(e.matches);
        }
      } catch {
        // ignore
      }
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const setTheme = useCallback((nextDark) => {
    const value = Boolean(nextDark);
    if (inLms) {
      setLmsDarkMode(value);
      try {
        localStorage.setItem(LMS_THEME_STORAGE_KEY, String(value));
      } catch {
        // ignore
      }
    } else {
      setPublicDarkMode(value);
      try {
        localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, String(value));
      } catch {
        // ignore
      }
    }
  }, [inLms]);

  const toggleTheme = useCallback(() => {
    setTheme(!isDarkMode);
  }, [isDarkMode, setTheme]);

  return (
    <ThemeContext.Provider value={{ isDarkMode, toggleTheme, setTheme, isLmsTheme: inLms }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
