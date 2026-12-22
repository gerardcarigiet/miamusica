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
        atelier: {
          canvas: '#0F0E0C',
          surface1: '#171512',
          surface2: '#201D19',
          surface3: '#2A2621',
        },
        paper: {
          canvas: '#F4F1EA',
          surface1: '#EBE6DC',
          surface2: '#FFFFFF',
          surface3: '#E0D9CC',
        },
        brass: {
          DEFAULT: '#C9A96E',
          hover: '#DEC088',
          deep: '#9A7432',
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
