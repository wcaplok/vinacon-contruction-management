import { Platform } from 'react-native';

export const color = {
  primary: '#1D4ED8',
  primaryLight: '#DBEAFE',
  text: '#1A1A1A',
  textMuted: '#5C5C5C',
  border: '#D4D4D4',
  bg: '#FFFFFF',
  bgMuted: '#F3F4F6',
  overlay: 'rgba(17,24,39,0.45)',
  status: {
    gray: ['#F3F4F6', '#374151'],
    blue: ['#DBEAFE', '#1E40AF'],
    yellow: ['#FEF3C7', '#92400E'],
    red: ['#FEE2E2', '#991B1B'],
    green: ['#DCFCE7', '#166534'],
    orange: ['#FFEDD5', '#9A3412'],
  },
} as const;

export const font = {
  family: Platform.select({ web: 'Inter, Arial, sans-serif', default: 'Inter' }) ?? 'Inter',
  mobile: { title: 20, body: 16, bodyStrong: 16, small: 16 },
  web: { title: 20, subtitle: 16, body: 14, bodyStrong: 14, small: 12 },
} as const;

export const touch = { minSize: 48 } as const;
