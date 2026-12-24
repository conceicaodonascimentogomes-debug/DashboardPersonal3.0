# Login Google no Android

O app usa PKCE e o deep link `com.monera.financy://auth/callback` para retornar do Google ao aplicativo. A URL deve permanecer na allowlist do Supabase Authentication. O login web continua redirecionando para a URL HTTPS da dashboard.
