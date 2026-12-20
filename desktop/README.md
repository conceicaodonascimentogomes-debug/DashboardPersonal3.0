# Monera Financy Desktop

Windows desktop shell built with Tauri 2. It opens the existing production web application at:

- `https://dashboardpersonal30.vercel.app`

## Architecture

- The browser version remains the canonical web application.
- The desktop executable loads the same HTTPS application in a native Windows window.
- Supabase Auth, user data synchronization, subscription checks, and Asaas checkout remain on the existing backend.
- Internet access is required. The executable intentionally does not include a local/offline copy of financial data or frontend code.
- No Tauri filesystem, shell, or system permissions are granted to the remote web content.

This first phase deliberately keeps the web origin unchanged. The current frontend uses `location.origin` for Google OAuth redirects and the checkout Edge Function restricts allowed origins. Loading the verified Vercel domain preserves those existing flows without weakening CORS.

## Local build (Windows)

Requirements: Node.js 22+, Rust stable/MSVC toolchain, and the Microsoft WebView2 Runtime.

```powershell
cd desktop
npm install
npm run tauri -- icon src-tauri/icons/monera.svg --output src-tauri/icons
npm run tauri -- build --bundles nsis
```

The NSIS installer is generated under `src-tauri/target/release/bundle/nsis/`.

## Important limitation

This is an online desktop client, not a standalone offline copy of the website. Web updates are delivered through Vercel, so the desktop app and browser stay on the same application version. The installer itself still needs to be built and tested on Windows before distribution.
