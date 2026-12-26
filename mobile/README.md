# Monera Financy Android 2.0

Projeto Android recriado do zero com Capacitor 7.

## Arquitetura
- Dashboard atual empacotada localmente em `www/index.html`; não usa `server.url` remoto.
- Supabase Auth continua usando o projeto de produção existente.
- Google OAuth usa Custom Tabs via Capacitor Browser.
- O callback `com.monera.financy://auth/callback` retorna ao app e troca o PKCE code por sessão.
- Nenhuma tabela, usuário, dado financeiro ou configuração do Supabase é alterada pelo build.

## Build
O workflow `.github/workflows/build-monera-android.yml` cria o projeto Android limpo, sincroniza os plugins nativos e gera APK debug.

Build automatizado habilitado para a branch de reconstrução Android 2.0.

Verificação do registro nativo do plugin Browser ajustada.

Novo disparo após correção da etapa de verificação.

Build reexecutado após simplificação da validação do plugin.

Plugins Capacitor App e Browser empacotados localmente com esbuild; removidas importações CDN esm.sh do WebView.


## Atualização visual 2.1.0
- Interface mobile refinada com hierarquia visual, cartões de resumo, navegação inferior e modais atualizados.
- Mantidos o fluxo de autenticação Google, o callback nativo, a integração Supabase e a verificação de acesso Premium.
- Build Android gerado pelo GitHub Actions na branch de reconstrução.
