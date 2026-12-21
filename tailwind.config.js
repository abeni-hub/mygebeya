/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Geist', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Geist', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#eef7f2',
          100: '#d7ecdf',
          200: '#b1d9c5',
          300: '#7fbea3',
          400: '#4d9d7f',
          500: '#2d8165',
          600: '#1f6651',
          700: '#1b5242',
          800: '#174135',
          900: '#13352c',
          950: '#0b241d',
        },
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(16 24 40 / 0.04), 0 1px 3px 0 rgb(16 24 40 / 0.06)',
        pop: '0 4px 6px -2px rgb(16 24 40 / 0.05), 0 12px 16px -4px rgb(16 24 40 / 0.08)',
      },
    },
  },
  plugins: [],
};
