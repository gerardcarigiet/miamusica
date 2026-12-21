/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        obsidian: {
          canvas: '#0B0B0C',
          surface1: '#131315',
          surface2: '#1B1B1E',
          surface3: '#252529',
        },
        paper: {
          canvas: '#F4F2ED',
          surface1: '#ECEAE3',
          surface2: '#FFFFFF',
          surface3: '#E2DFD7',
        },
        signal: {
          DEFAULT: '#E84A27',
          hover: '#FF5B36',
          light: '#D93D1A',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Display', 'Helvetica Neue', 'sans-serif'],
        mono: ['var(--font-mono)', 'JetBrains Mono', 'SF Mono', 'ui-monospace', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
}
