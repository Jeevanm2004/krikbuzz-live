/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        'on-surface': 'rgb(var(--color-on-surface) / <alpha-value>)',
        'surface-container': 'rgb(var(--color-surface-container) / <alpha-value>)',
        'on-surface-container': 'rgb(var(--color-on-surface-container) / <alpha-value>)',
        'surface-container-high': 'rgb(var(--color-surface-container-high) / <alpha-value>)',
        'on-surface-container-high': 'rgb(var(--color-on-surface-container-high) / <alpha-value>)',
        'on-surface-variant': 'rgb(var(--color-on-surface-variant) / <alpha-value>)',
        outline: 'rgb(var(--color-outline) / <alpha-value>)',
        'outline-variant': 'rgb(var(--color-outline-variant) / <alpha-value>)',
        'pitch-emerald': 'rgb(var(--color-pitch-emerald) / <alpha-value>)',
        'on-pitch-emerald': 'rgb(var(--color-on-pitch-emerald) / <alpha-value>)',
        'pitch-emerald-container': 'rgb(var(--color-pitch-emerald-container) / <alpha-value>)',
        'on-pitch-emerald-container': 'rgb(var(--color-on-pitch-emerald-container) / <alpha-value>)',
        'boundary-amber': 'rgb(var(--color-boundary-amber) / <alpha-value>)',
        'on-boundary-amber': 'rgb(var(--color-on-boundary-amber) / <alpha-value>)',
        'boundary-amber-container': 'rgb(var(--color-boundary-amber-container) / <alpha-value>)',
        'on-boundary-amber-container': 'rgb(var(--color-on-boundary-amber-container) / <alpha-value>)',
        'wicket-crimson': 'rgb(var(--color-wicket-crimson) / <alpha-value>)',
        'on-wicket-crimson': 'rgb(var(--color-on-wicket-crimson) / <alpha-value>)',
        'wicket-crimson-container': 'rgb(var(--color-wicket-crimson-container) / <alpha-value>)',
        'on-wicket-crimson-container': 'rgb(var(--color-on-wicket-crimson-container) / <alpha-value>)',
        'neutral-10': 'rgb(var(--color-neutral-10) / <alpha-value>)',
        'neutral-20': 'rgb(var(--color-outline) / <alpha-value>)',
        'neutral-30': 'rgb(var(--color-outline-variant) / <alpha-value>)',
        'neutral-70': 'rgb(var(--color-on-surface-variant) / <alpha-value>)',
        'neutral-90': 'rgb(var(--color-neutral-90) / <alpha-value>)'
      },
      borderRadius: {
        sm: '6px',
        DEFAULT: '8px',
        md: '12px',
        lg: '16px',
        full: '9999px'
      },
      spacing: {
        'gutter-xs': '4px',
        'gutter-sm': '8px',
        'gutter-md': '12px',
        'gutter-lg': '16px',
        'gutter-xl': '24px',
        section: '32px',
        'page-margin': '16px'
      },
      fontFamily: {
        display: ['"Alata"', 'sans-serif'],
        headline: ['"Alata"', 'sans-serif'],
        title: ['"Instrument Sans"', 'sans-serif'],
        body: ['"Instrument Sans"', 'sans-serif'],
        label: ['"Instrument Sans"', 'sans-serif'],
        mono: ['"Spline Sans Mono"', 'monospace']
      },
      fontSize: {
        'display-lg': ['40px', { lineHeight: '44px', letterSpacing: '-0.5px', fontWeight: '700' }],
        'display-lg-mobile': ['32px', { lineHeight: '36px', letterSpacing: '-0.25px', fontWeight: '700' }],
        'headline-lg': ['24px', { lineHeight: '30px', letterSpacing: '-0.2px', fontWeight: '700' }],
        'headline-md': ['18px', { lineHeight: '24px', letterSpacing: '0px', fontWeight: '600' }],
        'title-md': ['16px', { lineHeight: '22px', letterSpacing: '0px', fontWeight: '600' }],
        'body-md': ['14px', { lineHeight: '21px', letterSpacing: '0px', fontWeight: '400' }],
        'body-sm': ['13px', { lineHeight: '18px', letterSpacing: '0px', fontWeight: '400' }],
        'label-lg': ['14px', { lineHeight: '18px', letterSpacing: '0.1px', fontWeight: '600' }],
        'label-sm': ['12px', { lineHeight: '14px', letterSpacing: '0.4px', fontWeight: '600' }],
        'mono-score': ['36px', { lineHeight: '40px', letterSpacing: '-0.5px', fontWeight: '700' }],
        'mono-score-mobile': ['30px', { lineHeight: '34px', letterSpacing: '-0.5px', fontWeight: '700' }],
        'mono-md': ['14px', { lineHeight: '18px', letterSpacing: '0px', fontWeight: '600' }],
        'mono-sm': ['12px', { lineHeight: '16px', letterSpacing: '0px', fontWeight: '500' }]
      },
      transitionDuration: {
        'state-change': '100ms',
        'surface-enter': '200ms',
        'surface-exit': '150ms'
      },
      transitionTimingFunction: {
        'state-change': 'ease-out',
        'surface-enter': 'cubic-bezier(0.2, 0, 0, 1)',
        'surface-exit': 'cubic-bezier(0.3, 0, 1, 1)'
      }
    }
  },
  plugins: []
};
