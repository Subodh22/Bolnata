/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{html,ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // BOL brand — deep maroon, with a warm cream foreground for contrast.
        brand: {
          DEFAULT: '#7c2530',
          fg: '#f4ecd8',
          50: '#fbf1f1',
          100: '#f6e0e1',
          600: '#7c2530',
          700: '#651d27',
          800: '#511820'
        },
        // Warm ivory surfaces drawn from the ornamental logo.
        cream: {
          DEFAULT: '#f1ead6',
          50: '#fbf8ef',
          100: '#f6f0df',
          200: '#ece1c4',
          300: '#e0d2ac',
          400: '#d2bf8c'
        },
        // Secondary accents — antique gold + forest green.
        gold: {
          DEFAULT: '#b9933f',
          600: '#a87f33'
        },
        forest: {
          DEFAULT: '#2d5a4b',
          600: '#244c40'
        }
      }
    }
  },
  plugins: []
}
