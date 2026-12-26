/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f5f3ff',
          100: '#ede9fe',
          200: '#ddd6fe',
          500: '#7c3aed',
          600: '#6d28d9',
          700: '#5b21b6',
        },
        azure: {
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
        },
      },
      boxShadow: {
        card: '0 1px 3px rgba(15, 23, 42, 0.05), 0 8px 24px rgba(79, 70, 229, 0.05)',
        glow: '0 10px 30px -10px rgba(109, 40, 217, 0.25)',
      },
    },
  },
  plugins: [],
}
