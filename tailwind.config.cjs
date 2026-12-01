/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{html,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans Arabic"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Fraunces', '"IBM Plex Sans Arabic"', 'serif']
      },
      colors: {
        ink: 'var(--ink)',
        paper: 'var(--paper)',
        panel: 'var(--panel)',
        line: 'var(--line)',
        muted: 'var(--muted)',
        coral: 'var(--coral)',
        gold: 'var(--gold)',
        sage: 'var(--sage)',
        sea: 'var(--sea)'
      }
    }
  },
  plugins: []
}
