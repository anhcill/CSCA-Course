/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class', // Sử dụng class strategy cho dark mode
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#eff6ff',
          100: '#dbeafe',
          200: '#bfdbfe',
          300: '#93c5fd',
          400: '#60a5fa',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8', // Academic Blue - Primary Button & Active
          800: '#1e40af', // Primary Hover
          900: '#1e3a8a',
          950: '#0f294a', // Academic Navy
        },
        ocean: {
          50: '#f0f7fb',
          100: '#e1eff8',
          200: '#c5e2f3',
          300: '#9ecde9',
          400: '#6eaed5',
          500: '#4592bf',
          600: '#2b76a4',
          700: '#205b80',
          800: '#1a4560',
          900: '#142f42',
        },
        sunrise: {
          50: '#fff5f2',
          100: '#fce8df',
          500: '#f05d3b', // Cam mặt trời mọc Monet
          600: '#d84827',
        },
        dark: {
          bg: '#1a1a1a',
          'bg-secondary': '#2d2d2d',
          'text-primary': '#ffffff',
          'text-secondary': '#a0a0a0',
        },
        slate: {
          850: '#172033',
        },
      },
      backgroundColor: {
        dark: '#1a1a1a',
        light: '#ffffff',
      },
      textColor: {
        dark: '#ffffff',
        light: '#000000',
      },
    },
  },
  plugins: [],
}