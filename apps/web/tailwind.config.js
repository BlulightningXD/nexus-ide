/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'Fira Code', 'Consolas', 'monospace'],
      },
      colors: {
        nx: {
          bg: 'var(--nx-bg)',
          chrome: 'var(--nx-chrome)',
          panel: 'var(--nx-panel)',
          elevated: 'var(--nx-elevated)',
          border: 'var(--nx-border)',
          text: 'var(--nx-text)',
          muted: 'var(--nx-muted)',
          subtle: 'var(--nx-subtle)',
          accent: 'var(--nx-accent)',
          accentHover: 'var(--nx-accent-hover)',
        },
      },
    },
  },
  plugins: [],
};
