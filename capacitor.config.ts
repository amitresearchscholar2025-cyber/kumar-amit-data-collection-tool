import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kumaramit.datacollection',
  appName: 'KumarAmit Data Collection Tool',
  webDir: 'dist',
  server: {
    // Use https scheme so IndexedDB, Service Worker, Web Crypto & GPS persist reliably across app restarts!
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
