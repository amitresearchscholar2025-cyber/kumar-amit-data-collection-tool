/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Noto Sans Devanagari', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        brand: {
          50: '#eef8f6',
          100: '#d5eee9',
          200: '#aedcd4',
          300: '#7bc3b8',
          400: '#4aa397',
          500: '#2d867a',
          600: '#1f6c62',
          700: '#0f5c52',
          800: '#0f4942',
          900: '#103c37',
          950: '#07221f',
        },
        ochre: {
          50: '#fdf8ed',
          100: '#f9eccb',
          200: '#f2d592',
          300: '#eab856',
          400: '#d9a441',
          500: '#c78524',
          600: '#ab681c',
          700: '#894c1a',
          800: '#713e1c',
          900: '#5e341b',
        },
      },
      boxShadow: {
        subtle: '0 1px 2px 0 rgba(15, 23, 42, 0.04), 0 1px 3px 0 rgba(15, 23, 42, 0.05)',
        card: '0 1px 3px 0 rgba(15, 23, 42, 0.06), 0 4px 12px -2px rgba(15, 23, 42, 0.04)',
      },
    },
  },
  plugins: [],
};
