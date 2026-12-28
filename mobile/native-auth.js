import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';

// Bundle local npm plugin implementations into the WebView.
// Avoid CDN/esm.sh imports that can register a second Capacitor runtime.
window.MONERA_NATIVE_READY = Promise.resolve({ App, Browser });
