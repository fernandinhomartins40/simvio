# Simvio: plano de produto
> Gerado em 13/12/2026 a partir da auditoria FUSE e de pesquisa de mercado. Commit: fa18f21. Para implementar com o Claude Code: comece pela seção 9.

## 1. Resumo em uma página

**O que é.** SaaS brasileiro B2B de verificação de telefone por **SMS reverso**. Em vez de a empresa mandar um código por SMS, o usuário final toca num botão e envia, do próprio celular, um SMS com um desafio para o número da empresa. Um aparelho Android com chip da própria empresa recebe a mensagem pelo app receptor Simvio, que avisa o servidor; o servidor confere remetente, desafio e prazo e dispara um webhook assinado para o sistema do cliente (`SIMVIO_PRD.md` §1). Há painel web, API, página hospedada de verificação, exemplos em Node e PHP/Laravel e um servidor MCP para agentes de IA.

**Para quem.** Software houses, agências e pequenos SaaS brasileiros com cadastro pelo celular (`SIMVIO_PRD.md` §2).

**Por que alguém pagaria.** Para ter custo fixo e previsível (sem tarifa por SMS ou por verificação), usar o próprio número e ter a verificação pronta, com webhooks, expiração e diagnóstico, sem construir nada.

**Estado atual em uma frase.** Plataforma tecnicamente bem acabada e publicada em simvio.com.br (segurança 18/18 na matriz, 82 testes de integração da API segundo o piloto), mas o núcleo nunca foi validado com SMS real em aparelho físico e a publicação do app receptor na Google Play esbarra na política de permissões de SMS (`docs/STATUS.md`, pendências externas 1 e 3).

**Nota na matriz FUSE:** 75 (operacional, classe B). Produto SaaS 12/12, segurança 18/18, testes 5/18 (o piloto mostrou que a nota subestima), docs para agentes: nenhum.

**Recomendação: reposicionar e validar o núcleo antes de vender.** O software está pronto; o que não está provado é a premissa física (Android e chip recebendo de forma confiável, por fabricante) e a distribuição do app. A tese de venda também precisa mudar de "mais barato" (o SMS no Brasil custa de R$ 0,06 a R$ 0,12 em plataformas nacionais, então o plano de R$ 79 só compensa acima de algumas centenas de verificações por mês) para "imune a fraude de bombeamento de SMS, número próprio e custo fixo".

**Três próximos passos.**
1. Prova técnica com SMS real (`docs/PROVA_TECNICA.md`) em pelo menos 3 fabricantes, com a matriz de `docs/ANDROID.md` preenchida.
2. Decidir a distribuição do app receptor: Google Play no modo de app de SMS padrão, APK privado com desenvolvedor verificado, ou aparelhos gerenciados (ADR).
3. Piloto com 3 software houses reais medindo taxa de conclusão da verificação (quantos usuários de fato enviam o SMS).

## 2. Nome, marca e domínio

- **Domínio:** `simvio.com.br` e `www`, na VPS-A 72.60.10.108 (ficha do inventário). Pacote Android `br.com.simvio.receptor` (`docs/ANDROID.md`).
- **Nome:** fica Simvio.
- **O nome combina?** Sim. Curto, pronunciável, remete a "SIM" (chip) e "envio", e não descreve demais, o que permite crescer para outros canais. O PRD registra que o nome foi aprovado e que o registro da marca não foi confirmado (`SIMVIO_PRD.md` §1). Identidade visual pronta em `01_IDENTIDADE_VISUAL/` (petróleo e lima).
- **Pendências:** registro no INPI e perfis nas redes.

## 3. O que o produto faz hoje

Stack: Node com Fastify e Prisma 6.19.3 (PostgreSQL), worker na mesma imagem, React com Vite e Tailwind, Android em Kotlin com Jetpack Compose (`docs/STATUS.md`).

| Módulo | O que faz | Evidência |
|---|---|---|
| Motor de verificação | Criar, consultar e cancelar; idempotência; expiração; desafio de 128 bits guardado só como digest | `apps/api/src/modules/verifications/service.ts`; `docs/STATUS.md` |
| Aparelhos | Pareamento por código ou QR (5 min, uso único), teste de linha, troca de chip exige revalidação, diagnóstico de saúde, revogação | `apps/api/src/modules/devices/{service,health}.ts`; `apps/web/src/pages/app/Devices.tsx` |
| App receptor Android | Recebe SMS, fila cifrada, WorkManager, heartbeat; modo opcional de app de SMS padrão (recebe, grava, notifica, conversas e envio; encaminha só mensagens `SIMVIO`) | `apps/android/.../{SmsReceiver,SmsParser,SmsHandler,SmsBox,EventSender,SecureStore,Work,MessagesActivity}.kt` |
| Página hospedada | `/v/:token` com botão de SMS, copiar e QR para desktop | `apps/web/src/pages/VerifyPage.tsx` |
| Webhooks | Outbox, HMAC, novas tentativas, reentrega, proteção contra SSRF | `apps/api/src/modules/{outbox.ts,webhooks}`; `apps/api/src/test/webhooks.test.ts` |
| Painel | Aplicações, chaves de API, aparelhos, verificações, webhooks, equipe, assinatura, configurações | `apps/web/src/pages/app/*` |
| Planos | Essencial R$ 79 (1 aplicação, 1 aparelho), Profissional R$ 179 (5 e 2), Agência R$ 399 (20 e 5); sandbox à parte | `apps/api/src/modules/plans.ts`; `apps/web/src/pages/Landing.tsx` |
| Cobrança | Assinatura no Asaas (checkout, sincronização, cancelamento, webhook), bloqueio da produção 7 dias após atraso | `apps/api/src/modules/billing.ts`; `apps/api/src/routes/billing.ts`; `apps/api/src/test/billing.test.ts` |
| Superadmin | Organizações, plano manual, suspender e reativar, com TOTP e códigos de recuperação | `apps/api/src/routes/admin.ts`; `apps/web/src/pages/admin/*`; `apps/api/src/test/admin.test.ts` |
| Agentes de IA | Servidor MCP remoto em `/api/mcp` com chave de agente por organização | `apps/api/src/modules/agentKeys.ts`; `apps/web/src/pages/app/Agents.tsx`; `apps/api/src/test/mcp.test.ts` |
| Retenção | Telefone 7 dias, histórico 30, auditoria 90 | `apps/api/src/modules/retention.ts`; `apps/api/src/test/retention.test.ts` |
| Integração | OpenAPI 3.1, exemplos Node e PHP/Laravel | `docs/openapi.yaml`; `examples/` |
| Operação | Compose, Nginx, backup cifrado, smoke test, deploy GHCR para VPS com volta para a release anterior | `scripts/{backup.sh,restore.sh,smoke.mjs,vps-deploy.sh}`; `docs/DEPLOY.md` |
| Lojas | Página de exclusão de conta exigida pela Play Store | `apps/web/src/pages/DeleteAccount.tsx`; último commit |

## 4. O que falta ou está quebrado

| Item | Evidência | Gravidade |
|---|---|---|
| SMS real nunca validado em aparelho físico | `docs/STATUS.md`, pendência externa 1; coluna "SMS real" com ⏳ em todo o núcleo | P0 |
| Política da Google Play: verificação de conta por acesso amplo a SMS é uso inválido; só o app de SMS padrão pode usar `RECEIVE_SMS`, com formulário de declaração e revisão | [Google Play, política de SMS](https://support.google.com/googleplay/android-developer/answer/10208820); `docs/STATUS.md` pendência 3 | P0 |
| Comportamento em segundo plano por fabricante não medido | `docs/STATUS.md`, pendência 2 | P1 |
| Distribuição fora da Play exige atenção à verificação de desenvolvedor Android (setembro de 2026 em alguns países, global em 2027) | [Google, verificação de desenvolvedor](https://support.google.com/android-developer-console/answer/16561738?hl=en) | P1 |
| Correção do rollback do deploy pronta no piloto (commit 1bead79), sem push | Registro do piloto | P2 |
| Telas do painel sem teste automatizado (só typecheck e build) | `docs/STATUS.md` | P1 |
| Superadmin por bootstrap nunca executado | `docs/STATUS.md` | P2 |
| Sem `CLAUDE.md` ou `AGENTS.md` | Matriz, "docs para agentes: nenhum" | P2 |
| Prisma 6.19.3 com alerta do `npm audit` na CLI; correção exige Prisma 7 | `docs/STATUS.md`, riscos | P3 |
| Backup com AES-CBC sem autenticação no arquivo (integridade por SHA-256 separado) | `docs/STATUS.md`, riscos | P2 |
| Sem métrica pública de capacidade ou SLA (correto não prometer sem medir) | `SIMVIO_PRD.md` §3 | P2 |
| Sem plano B quando o usuário não envia o SMS (abandono) | Hipótese aberta em `SIMVIO_PRD.md` §2 | P1 |
| Exemplo Laravel não rodado num projeto real | `docs/STATUS.md` | P2 |
| Sem pesquisa primária de demanda | `SIMVIO_PRD.md` §2 | P1 |

## 5. Pesquisa de mercado

### 5.1 Público e problema
- **Público:** quem precisa confirmar que o usuário controla o número de celular: cadastros de apps, marketplaces, sistemas de agendamento e delivery feitos por software houses.
- **Problema declarado:** custo variável do SMS e dos provedores de verificação, e o trabalho de construir validação própria com um Android (`SIMVIO_PRD.md` §2).
- **Problema adicional (inferido):** a fraude de bombeamento de SMS, em que robôs pedem códigos para números caros e geram cobrança para a empresa. No SMS reverso a empresa não envia nada, então esse ataque não gera custo. É um argumento mais forte que preço, mas precisa ser comprovado com casos.
- **Limite honesto:** o PRD diz que a verificação prova controle do número naquele momento, não identidade, e que bancos e pagamentos críticos ficam fora (`SIMVIO_PRD.md` §1 e §2).

### 5.2 Concorrentes e alternativas
Preços vistos em 12 e 13/12/2026.

| Nome | País | O que faz | Preço público | Ponto forte | Ponto fraco | Fonte |
|---|---|---|---|---|---|---|
| Twilio Verify | EUA | Verificação por SMS, WhatsApp, voz, e-mail, push | US$ 0,05 por verificação concluída + taxa do canal | Completo, global | Em dólar, custo por uso | [Twilio Verify](https://www.twilio.com/en-us/verify/pricing) |
| Twilio SMS para o Brasil | EUA | Envio de SMS | US$ 0,0599 por mensagem | API madura | Caro no Brasil | [Twilio SMS Brasil](https://www.twilio.com/en-us/sms/pricing/br) |
| Zenvia | BR | Plataforma de SMS | R$ 0,10 por SMS no pacote de R$ 100 (1.000 SMS), até R$ 0,07 em pacotes maiores | Marca nacional | Custo por mensagem | [Hackceleration](https://hackceleration.com/pt/labs/melhor/disparo-de-sms) |
| Comtele | BR | SMS | R$ 0,12 a R$ 0,087 (rota premium) | Rota premium para OTP | Custo por mensagem | idem |
| Mobizon | BR | SMS | R$ 0,06 por segmento | Barato | Acento dobra o custo | idem |
| IAGENTE, SMS Barato | BR | SMS | R$ 0,099 a R$ 0,079 (IAGENTE); R$ 0,079 a R$ 0,065 (SMS Barato) | Barato em volume | Custo por mensagem | idem |
| WhatsApp, modelo de autenticação | Global | Código pelo WhatsApp | Cerca de US$ 0,0068 por mensagem no Brasil (estimativa da Meta) | Muito barato e o brasileiro usa WhatsApp | Exige conta Meta e template aprovado | [Meta, preços](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) |
| Open Gateway das operadoras (Number Verify, SIM Swap) | BR | Verificação pela rede da operadora, lançada por Claro, TIM e Vivo em 28/11/2023 | Não publicado | Sem ação do usuário, antifraude | Foco em grandes empresas e bancos | [GSMA](https://www.gsma.com/newsroom/press-release/brazilian-mobile-industry-launches-three-anti-fraud-network-services-and-becomes-pioneer-for-gsma-open-gateway/) |
| Faça você mesmo (Android próprio) | BR | Receber SMS num aparelho e programar a validação | Custo de desenvolvimento | Controle total | Manutenção, segurança, disponibilidade | `SIMVIO_PRD.md` §2 |

Não encontrei concorrente brasileiro de SMS reverso como serviço com preço público nesta pesquisa.

### 5.3 Tamanho e tendências
- Não encontrei número confiável e público do volume de verificações por SMS no Brasil. O plano não estima o mercado em reais.
- **Ponto de equilíbrio contra SMS nacional (cálculo inferido):** R$ 79 por mês equivale a 790 SMS a R$ 0,10 (Zenvia) ou cerca de 1.300 a R$ 0,06 (Mobizon). Abaixo disso, o SMS tradicional sai mais barato, sem contar aparelho, chip e internet do receptor, que ficam com o contratante (`SIMVIO_PRD.md` §1).
- **Tendências:** WhatsApp como canal de autenticação muito mais barato que SMS; operadoras vendendo verificação pela rede (Open Gateway); Google endurecendo o uso de permissões de SMS e a instalação fora da loja (verificação de desenvolvedor).

### 5.4 O que faz o cliente pagar e o que reclama das alternativas
- **Paga por:** previsibilidade, fim da fraude de bombeamento, número próprio (o usuário reconhece o remetente), integração pronta em português.
- **Reclama (inferido):** conta de SMS que oscila; códigos que não chegam; custo em dólar dos provedores globais.
- **Objeções esperadas ao Simvio (inferido):** manter Android e chip ligados; usuário pode pagar o SMS à operadora; atrito de enviar em vez de receber; risco de o app sair da loja.

### 5.5 Diferencial possível
1. **Antifraude por desenho:** a empresa nunca envia SMS, então robôs não geram custo.
2. **Custo fixo e número próprio.**
3. **Engenharia de confiança já pronta:** webhooks assinados, SSRF, retenção, auditoria, 2FA, MCP para agentes.
4. **Combinação com outros canais (proposta):** usar o Simvio como primeira opção e cair para o provedor de OTP do próprio cliente quando o usuário não enviar o SMS.

## 6. Proposta de produto

**Posicionamento em uma frase.** "Verificação de celular sem custo por mensagem e sem fraude de bombeamento: o usuário confirma enviando um SMS para o seu número."

**Cliente ideal.** Software house ou SaaS brasileiro com 1.000 a 20.000 cadastros por mês, que já teve conta de SMS inflada por robôs ou quer custo fixo, e que tem alguém capaz de manter um Android ligado num escritório.

**Proposta de valor.** Previsível, à prova de bombeamento, pronto para integrar em uma tarde, com diagnóstico do aparelho.

**Planos e preços.** Manter os do código até o piloto provar valor, com dois ajustes:

| Plano | Preço | Lógica |
|---|---|---|
| Essencial | R$ 79/mês (1 aplicação, 1 aparelho) | Equivale a ~790 SMS nacionais a R$ 0,10 |
| Profissional | R$ 179/mês (5 aplicações, 2 aparelhos) | Dois aparelhos dão redundância, que é o que o cliente sério quer |
| Agência | R$ 399/mês (20 aplicações, 5 aparelhos) | Para software houses com vários clientes |
| Piloto (sugestão) | 60 dias grátis para 3 a 5 software houses, com acompanhamento | Validar conclusão e operação antes de cobrar |
| Aparelho gerenciado (fase 3, ideia) | A definir | Simvio fornece e opera o Android e o chip; só se a demanda justificar |

**Canais.** Venda direta a software houses (canal do PRD); conteúdo técnico sobre fraude de bombeamento de SMS; exemplos prontos para Laravel e Node; presença em comunidades de desenvolvedores; servidor MCP como vitrine para quem integra com agentes.

**Funil.** Artigo ou indicação → landing com calculadora de custo → cadastro → sandbox com aparelho simulado → parear um Android → primeira verificação real → integração → produção → assinatura no Asaas.

## 7. Inventário completo de melhorias

| ID | Área | Melhoria | Por que importa | Prior. | Esf. | Critério de pronto |
|---|---|---|---|---|---|---|
| S-01 | qualidade | Prova técnica com SMS real em 3 ou mais fabricantes | Núcleo nunca provado | P0 | M | Matriz de `docs/ANDROID.md` preenchida com resultados |
| S-02 | produto | ADR de distribuição do receptor (Play como app de SMS padrão, APK privado com desenvolvedor verificado, aparelhos gerenciados) | Política da Play | P0 | P | ADR aprovado pelo Charles |
| S-03 | produto | Medir latência e taxa de entrega do SMS reverso por operadora | Promessa ao cliente | P1 | M | Relatório com mediana e pior caso por operadora |
| S-04 | produto | Webhook `fallback_suggested` quando o usuário não envia em X segundos | Reduz abandono | P1 | M | Evento documentado no OpenAPI e testado |
| S-05 | produto | Funil da página de verificação (abriu, tocou, enviou, confirmou) | Hipótese central | P1 | M | Painel mostra taxas por aplicação, sem guardar telefone além da retenção |
| S-06 | UX | Página de verificação com texto testado ("seu SMS pode ter custo da operadora") | Transparência e conversão | P1 | P | Teste com 10 usuários |
| S-07 | produto | Pool de aparelhos com failover automático | Disponibilidade | P1 | M | Aparelho sem heartbeat sai do pool; teste |
| S-08 | produto | Alertas de aparelho fora do ar por e-mail e webhook | Operação do cliente | P1 | P | Alerta em até 5 min |
| S-09 | infraestrutura | Publicar o commit do piloto de volta à release anterior quando o `up` falha | Deploy seguro | P2 | P | Push aprovado e deploy verde |
| S-10 | qualidade | Testes Playwright do painel e da página `/v/:token` | Telas sem teste | P1 | M | Fluxos principais cobertos no CI |
| S-11 | qualidade | Rodar o bootstrap de superadmin em teste automatizado | Nunca executado | P2 | P | Teste cria e promove superadmin |
| S-12 | qualidade | Exemplo Laravel num projeto real em CI | Confiança do integrador | P2 | M | Job que sobe Laravel e valida assinatura |
| S-13 | segurança | Backup com cifra autenticada (age ou AES-GCM) | Integridade no próprio arquivo | P2 | P | Arquivo adulterado falha na decifragem |
| S-14 | segurança | Atualizar para Prisma 7 | Alerta do `npm audit` | P3 | M | Migração sem mudança de schema; testes verdes |
| S-15 | segurança | Revisão de segurança do app Android (armazenamento, rede, revogação) | App com acesso a SMS | P1 | M | Relatório e correções |
| S-16 | LGPD | Revisar política de privacidade para o modo de app de SMS padrão (o app vê todas as mensagens do aparelho) | Dados de terceiros | P1 | P | Texto revisado e coerente com o código |
| S-17 | LGPD | Termo do contratante sobre o chip e o aparelho dedicados (não usar chip pessoal) | Evitar mistura de dados | P1 | P | Aviso no pareamento e nos termos |
| S-18 | LGPD | Relatório de tratamento de dados (ROPA) e DPA para clientes B2B | Venda B2B exige | P2 | M | Documento publicado |
| S-19 | vendas/cobrança | Teste real de cobrança no Asaas | Receita | P1 | P | Assinatura paga e sincronizada |
| S-20 | vendas/cobrança | Calculadora de economia na landing (volume, preço do SMS atual, fraude) | Argumento de venda | P1 | P | Calculadora com fórmula visível |
| S-21 | vendas/cobrança | Plano piloto de 60 dias pelo superadmin | Validação | P1 | P | Plano manual com data de fim e aviso |
| S-22 | marketing/SEO | Artigos sobre fraude de bombeamento de SMS e verificação reversa | Canal de aquisição | P2 | M | 5 artigos publicados |
| S-23 | marketing/SEO | Página de comparação honesta com SMS e WhatsApp | Confiança | P2 | P | Página com fontes |
| S-24 | marketing/SEO | Casos do piloto | Prova social | P2 | P | 2 casos com números |
| S-25 | onboarding | Assistente de pareamento com checklist de fabricante (economia de bateria, inicialização automática) | Segundo plano por fabricante | P1 | M | Checklist por marca no app e no painel |
| S-26 | onboarding | Sandbox com aparelho simulado no navegador | Testar sem Android | P2 | M | Simulador envia evento de teste |
| S-27 | suporte | Central de ajuda e página de status | Suporte B2B | P2 | P | Status público e 10 artigos |
| S-28 | infraestrutura | Monitor externo de `/api/readyz` | Alerta | P1 | P | Alerta em 5 min |
| S-29 | infraestrutura | Benchmark de capacidade e limites publicados | O PRD proíbe prometer sem medir | P2 | M | Limites medidos e documentados |
| S-30 | produto | SDKs leves (JS para a página, PHP e Node para o servidor) publicados nos registros | Integração rápida | P2 | M | Pacotes publicados com versão |
| S-31 | produto | Modo "confirmar número já cadastrado" (reverificação periódica) | Novo uso | P3 | M | Endpoint e exemplo |
| S-32 | produto | Plugin para WordPress ou WooCommerce | Canal de massa (inferido) | P3 | G | Plugin publicado |
| S-33 | produto | Avaliar integração com Number Verify das operadoras como canal adicional | Tendência do mercado | P3 | G | Estudo com custos reais |
| S-34 | produto | Opção de canal WhatsApp do próprio cliente como alternativa | O PRD deixou de fora; o mercado vai para lá | P3 | G | Decisão em ADR antes de qualquer código |
| S-35 | infraestrutura | Aparelho gerenciado pela Simvio (hardware como serviço) | Remove a maior objeção | P3 | G | Estudo de custo e piloto |
| S-36 | qualidade | `CLAUDE.md` na raiz | Matriz: sem docs para agentes | P2 | P | Arquivo com regras e portões |
| S-37 | mobile | Assinatura e distribuição do APK com chave guardada fora do repositório | `docs/STATUS.md` pendência 3 | P1 | P | APK assinado e procedimento documentado |
| S-38 | mobile | Registro como desenvolvedor verificado no Android Developer Console | Instalação fora da loja | P1 | P | Conta verificada e app registrado |
| S-39 | mobile | Atualização do app receptor sem loja (aviso de nova versão e link) | Caso o APK seja privado | P2 | M | App avisa e baixa a versão nova |
| S-40 | produto | Relatório mensal ao cliente (verificações, conclusão, economia estimada) | Retenção | P2 | M | E-mail mensal |
| S-41 | segurança | Rotação de chaves de API e de agente com período de convivência | Operação B2B | P2 | P | Duas chaves válidas por até 24 h |
| S-42 | produto | Domínio próprio do cliente na página de verificação | Confiança do usuário final | P3 | M | CNAME configurável com certificado |

## 8. Roteiro em fases

### Fase 0: provar o núcleo (2 semanas)
- **Itens:** S-01, S-02, S-03, S-09, S-28, S-36.
- **Critério de saída:** SMS real verificado ponta a ponta em 3 fabricantes, com latência medida; decisão de distribuição tomada.

### Fase 1: produto vendável mínimo (3 semanas)
- **Itens:** S-04, S-05, S-06, S-07, S-08, S-10, S-15, S-16, S-17, S-19, S-20, S-21, S-25, S-37, S-38.
- **Critério de saída:** piloto com 3 software houses ativo; taxa de conclusão medida; cobrança testada.

### Fase 2: lançamento (4 a 8 semanas)
- **Itens:** S-11, S-12, S-13, S-18, S-22, S-23, S-24, S-26, S-27, S-29, S-30, S-39, S-40, S-41.
- **Critério de saída:** 20 organizações pagantes; conclusão média acima da meta da seção 10.

### Fase 3: crescimento
- **Itens:** S-14, S-31, S-32, S-33, S-34, S-35, S-42.
- **Critério de saída:** decisão sobre novos canais e aparelho gerenciado baseada em dados do piloto.

## 9. Plano de execução para o Claude Code

O repositório não tem `CLAUDE.md` nem `AGENTS.md`; existe `PROMPT_IMPLEMENTACAO_CLAUDE.md` e `LEIA-ME_PRIMEIRO.md`, e a pasta `99_HISTORICO_NAO_IMPLEMENTAR/` não deve ser implementada (o nome diz). Testes da API rodam contra Postgres real: `npm test -w @simvio/api`. Push na `main` dispara "Build e deploy (GHCR -> VPS)" quando a variável de deploy está ligada; trabalhe em branch e PR.

### Tarefa 1: CLAUDE.md
- **Objetivo:** contexto estável para as próximas sessões.
- **Fecha:** S-36.
- **Arquivos prováveis:** `CLAUDE.md` (novo).
- **Passos:** resumir o PRD, os limites ("não é KYC", "não prometer capacidade sem medir"), a estrutura, os comandos de teste, o aviso de deploy e a regra de não implementar `99_HISTORICO_NAO_IMPLEMENTAR/`.
- **Critério de aceite:** arquivo curto, sem segredo.
- **Prompt para o Claude Code:**
```
Read LEIA-ME_PRIMEIRO.md, SIMVIO_PRD.md, PROMPT_IMPLEMENTACAO_CLAUDE.md and docs/STATUS.md. Write a concise root CLAUDE.md in Portuguese: what Simvio is and is not (not KYC, no SMS sending), repo layout, how to run API tests against Postgres, the rule never to implement anything from 99_HISTORICO_NAO_IMPLEMENTAR, the rule not to advertise capacity or savings without measurement, and a warning that pushes to main can deploy. No secrets or env values. Open a PR.
```

### Tarefa 2: kit da prova técnica com SMS real
- **Objetivo:** tornar a prova repetível e registrável.
- **Fecha:** S-01, S-03, S-25.
- **Arquivos prováveis:** `docs/PROVA_TECNICA.md`, `docs/ANDROID.md`, `apps/android/.../Diagnostics.kt`, `apps/api/src/modules/devices/health.ts`, `scripts/`.
- **Passos:** registrar no evento do aparelho os tempos (recebido no aparelho, enviado ao servidor) sem guardar conteúdo; script que gera relatório de latência por aparelho; checklist por fabricante no app.
- **Critério de aceite:** relatório gerado a partir de uma sessão de teste com aparelho simulado; nenhum telefone completo em log.
- **Prompt para o Claude Code:**
```
Make the real-SMS technical proof repeatable. In the Android receiver, include in each device event the timestamps when the SMS was received and when it was sent to the server (no message content, no full phone numbers). Store them on the server, and add a script under scripts/ that outputs a latency and delivery report per device and carrier for a date range. Add a per-manufacturer battery and autostart checklist screen in the app and link it from the device page in the web panel. Update docs/PROVA_TECNICA.md and docs/ANDROID.md with the procedure and the results table to fill. Tests for the API side; JVM tests for the parser changes.
```

### Tarefa 3: ADR de distribuição do app receptor
- **Objetivo:** decidir como o app chega ao aparelho do cliente.
- **Fecha:** S-02, S-37, S-38.
- **Arquivos prováveis:** `docs/adr/0001-distribuicao-receptor.md` (novo), `05_PLAY_STORE/`, `docs/ANDROID.md`.
- **Passos:** comparar Google Play como app de SMS padrão (exige ser o app padrão antes de pedir a permissão e formulário de declaração), APK privado com desenvolvedor verificado (conta de distribuição limitada até 50 aparelhos) e aparelhos gerenciados; citar as páginas oficiais com data.
- **Critério de aceite:** ADR com recomendação e decisão marcada como pendente do Charles.
- **Prompt para o Claude Code:**
```
Write docs/adr/0001-distribuicao-receptor.md comparing three ways to distribute the Android receiver: (1) Google Play as the default SMS handler with the SMS permissions declaration form, (2) private signed APK with Android developer verification (including the limited distribution account option), (3) managed devices through an enterprise store. Fetch and quote the current official Google pages with the date you read them; do not rely on memory. List what each option requires in code (the app already has an optional default SMS app mode) and in operations. Recommend one but mark the decision as pending the owner. Do not change code in this PR.
```

### Tarefa 4: funil e fallback
- **Objetivo:** medir e reduzir abandono.
- **Fecha:** S-04, S-05, S-06.
- **Arquivos prováveis:** `apps/web/src/pages/VerifyPage.tsx`, `apps/api/src/modules/verifications/service.ts`, `apps/api/src/modules/outbox.ts`, `docs/openapi.yaml`, `apps/web/src/pages/app/Verifications.tsx`.
- **Passos:** eventos da página (aberta, botão tocado) sem dado pessoal; novo evento de webhook quando a sessão passa X segundos sem SMS, configurável por aplicação; painel com o funil; texto sobre custo da operadora.
- **Critério de aceite:** OpenAPI sem erros no `redocly lint`; testes do evento; retenção respeitada.
- **Prompt para o Claude Code:**
```
Add a verification funnel and a fallback signal. The hosted page /v/:token reports "opened" and "sms_button_tapped" events (no personal data). Add a per-application setting fallbackAfterSeconds; when a pending verification passes it without a valid SMS, emit a signed webhook event verification.fallback_suggested through the existing outbox so the customer can switch to its own OTP provider. Show funnel rates per application on the Verifications page. Add a short notice on the page that the operator may charge for the SMS. Update docs/openapi.yaml and keep redocly lint clean. Integration tests against Postgres. Respect the retention rules in retention.ts.
```

### Tarefa 5: pool de aparelhos e alertas
- **Objetivo:** disponibilidade com mais de um aparelho.
- **Fecha:** S-07, S-08.
- **Arquivos prováveis:** `apps/api/src/modules/devices/{service,health}.ts`, `apps/api/src/modules/verifications/service.ts`, `apps/api/src/modules/worker`.
- **Passos:** escolher aparelho saudável na criação da sessão; tirar do pool quem perdeu o heartbeat; alertar por e-mail e webhook.
- **Critério de aceite:** teste com dois aparelhos, um caindo no meio.
- **Prompt para o Claude Code:**
```
Implement device pooling: when creating a verification, pick a healthy receiving line among the application's devices (last heartbeat within the configured window, SMS permission granted, line verified), spreading load. Devices that miss heartbeats leave the pool and trigger an alert by email and a signed webhook device.unhealthy, with a recovery event when they come back. Integration tests with two devices where one goes stale mid-flow. Keep plan limits from plans.ts.
```

### Tarefa 6: testes do painel e da página pública
- **Objetivo:** fechar a lacuna de testes de interface.
- **Fecha:** S-10, S-11.
- **Arquivos prováveis:** `apps/web/` (Playwright novo), `.github/workflows/*`, `apps/api/src/test/`.
- **Passos:** Playwright para cadastro, criar aplicação, parear com aparelho simulado, verificação na página pública; teste do bootstrap de superadmin.
- **Critério de aceite:** suíte no CI verde.
- **Prompt para o Claude Code:**
```
Add Playwright end-to-end tests for the web app: sign up and email confirmation (using the test mail transport), create an application, pair a simulated device over HTTP as scripts/smoke.mjs does, run a verification through /v/:token and see it confirmed in the panel. Add an API test that runs the --super-admin bootstrap and checks the audit entry. Wire both into CI. Do not install new browsers outside the Playwright documented way for CI.
```

### Tarefa 7: calculadora de economia e página de comparação
- **Objetivo:** argumento de venda honesto.
- **Fecha:** S-20, S-23.
- **Arquivos prováveis:** `apps/web/src/pages/Landing.tsx`, nova página de comparação.
- **Passos:** entrada de volume mensal e preço atual por SMS; mostrar ponto de equilíbrio com o plano escolhido; incluir custo do chip informado pelo usuário; fontes datadas na comparação.
- **Critério de aceite:** fórmula visível; nenhum percentual de economia fixo anunciado (regra do PRD).
- **Prompt para o Claude Code:**
```
Add a cost calculator to the landing: the visitor types monthly verifications, current price per SMS and their own monthly cost for chip and internet; show the break-even against each plan from plans.ts with the formula visible. Never display a fixed savings percentage (SIMVIO_PRD.md section 2 forbids it). Add a comparison page (SMS, WhatsApp authentication, reverse SMS) that explains trade-offs, including that the end user may pay the SMS and that reverse SMS is not KYC. Use the existing visual identity.
```

### Tarefa 8: operação segura
- **Objetivo:** deploy e backup mais robustos.
- **Fecha:** S-09, S-13, S-28.
- **Arquivos prováveis:** `scripts/{vps-deploy.sh,backup.sh,restore.sh}`, `.github/workflows/*`.
- **Passos:** aplicar o patch do piloto (volta para a release anterior quando o `up` falha); trocar a cifra do backup por uma autenticada mantendo a restauração dos arquivos antigos; monitor agendado.
- **Critério de aceite:** testes dos scripts; arquivo adulterado falha.
- **Prompt para o Claude Code:**
```
Apply the FUSE pilot change so scripts/vps-deploy.sh rolls back to the previous release also when docker compose up itself fails. Then switch scripts/backup.sh to authenticated encryption (age with a public key from the server env, or AES-GCM), keep scripts/restore.sh able to read old backups, and add a test that a tampered file fails. Add a scheduled uptime workflow for https://simvio.com.br/api/readyz. Do not run anything on the VPS and never commit keys.
```

## 10. Métricas de sucesso

| Métrica | Meta inicial (inferida) |
|---|---|
| Taxa de conclusão (verificações confirmadas sobre iniciadas) | > 70% no piloto |
| Latência mediana do SMS reverso (envio do usuário até webhook) | < 15 s, medida por operadora |
| Disponibilidade do aparelho (heartbeat em dia) | > 99% com dois aparelhos |
| Tempo de integração do cliente | < 1 dia |
| Organizações pagantes após o piloto | 3 de 5 |
| Churn mensal | < 4% |
| Incidentes de segurança | 0 |

## 11. Riscos, dependências e decisões do Charles

**Só o Charles pode fazer:**
1. Prova com aparelhos físicos e chips (pendência 1 do `docs/STATUS.md`).
2. Decidir a distribuição (ADR da tarefa 3), criar a chave de assinatura do APK fora do repositório e verificar a conta de desenvolvedor.
3. Se escolher a Play: preencher a declaração de permissões de SMS (aprovação não garantida).
4. Autorizar o push do commit do piloto.
5. Teste real de cobrança no Asaas.
6. Recrutar 3 a 5 software houses para o piloto.
7. Registro da marca no INPI.

**Riscos:**
- **Política da Google Play** (o mais grave): verificação por acesso amplo a SMS é uso inválido ([Google Play](https://support.google.com/googleplay/android-developer/answer/10208820)).
- **Instalação fora da loja** ficando mais restrita com a verificação de desenvolvedor ([Google](https://support.google.com/android-developer-console/answer/16561738?hl=en)).
- **Atrito do usuário:** enviar SMS é menos natural que receber código; pode haver custo da operadora.
- **Concorrência de canais baratos:** autenticação pelo WhatsApp a cerca de US$ 0,0068 por mensagem no Brasil.
- **Operação do cliente:** aparelho desligado, bateria otimizada, troca de chip.
- **Repositório público** (`fernandinhomartins40/simvio` segundo o inventário): decisão de manter aberto.

## 12. Fontes
Consultadas em 12 e 13/12/2026.
- Google Play, política de permissões de SMS e registro de chamadas: https://support.google.com/googleplay/android-developer/answer/10208820
- Google, verificação de desenvolvedor Android: https://support.google.com/android-developer-console/answer/16561738?hl=en
- Twilio Verify, preços: https://www.twilio.com/en-us/verify/pricing
- Twilio SMS, preços para o Brasil: https://www.twilio.com/en-us/sms/pricing/br
- Hackceleration, plataformas de SMS no Brasil (Zenvia, Comtele, Mobizon, IAGENTE, SMS Barato): https://hackceleration.com/pt/labs/melhor/disparo-de-sms
- Meta, preços da WhatsApp Business Platform: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- GSMA, lançamento do Open Gateway no Brasil: https://www.gsma.com/newsroom/press-release/brazilian-mobile-industry-launches-three-anti-fraud-network-services-and-becomes-pioneer-for-gsma-open-gateway/
- Documentos do repositório: `SIMVIO_PRD.md`, `docs/STATUS.md`, `docs/PROVA_TECNICA.md`, `docs/ANDROID.md`, `apps/api/src/modules/plans.ts`, `apps/api/src/modules/billing.ts`.
