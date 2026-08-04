/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        panel: '#1e1e2e',
        panelLight: '#2a2a3c',
        accent: '#7c6cff',
      },
    },
  },
  plugins: [],
};
