# Monera Financy para Android

Este projeto empacota a dashboard web existente em um aplicativo Android usando Capacitor. A interface e os dados continuam hospedados em https://dashboardpersonal30.vercel.app e exigem internet.

## Build

O workflow `.github/workflows/build-monera-android.yml` gera um APK de teste (debug) no GitHub Actions. O arquivo fica no artefato `Monera-Financy-Android-APK`.

## Observações antes da distribuição

- O APK de debug serve para instalação e testes; não é uma versão assinada para publicação na Play Store.
- Testar login por e-mail, sessão, Google OAuth, checkout PIX/Asaas, links externos, retorno de pagamento e reconexão após perda de internet em um aparelho Android real.
- O login Google pode exigir abrir o fluxo OAuth no navegador do sistema em vez de dentro do WebView. Não considerar o app pronto para distribuição até validar esse fluxo.
- A dashboard, Supabase e Asaas não são alterados por este wrapper.
