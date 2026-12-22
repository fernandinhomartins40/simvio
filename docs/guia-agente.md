# Guia para agentes de IA: integrar a Simvio

A Simvio tem dois modos:

- **Verificação (passivo):** o usuário envia um SMS do próprio número para um Android receptor, e a Simvio confirma.
- **Envio de SMS (ativo, planos pagos):** a aplicação pede pela API e o Android do cliente, com o app **Simvio Completo**, envia o SMS pelo próprio chip.

## Ordem de configuração

1. `ver_situacao` mostra o que já está pronto.
2. `criar_aplicacao` cria a aplicação (use `listar_aplicacoes` antes, para não duplicar).
3. `criar_chave_api` com ambiente `test` gera a chave do servidor. Grave em variável de ambiente, nunca no código nem no navegador.
4. `gerar_codigo_de_pareamento` gera o código para o app Simvio. A pessoa digita o código no Android e confirma o número do chip no app.
5. `criar_aviso_automatico` cadastra o endereço HTTPS que recebe os avisos. Grave o segredo de assinatura em variável de ambiente.
6. `definir_urls_de_retorno` libera os endereços de volta ao site, se a integração usar `redirect_url`.
7. `criar_verificacao_de_teste` cria uma sessão de teste. O dono do número envia o SMS; `consultar_verificacoes` mostra o resultado.

## Fluxo no servidor do cliente

1. O servidor cria a verificação com `POST /api/v1/verifications`, usando `Authorization: Bearer sk_test_...` e o cabeçalho `Idempotency-Key`.
2. O servidor leva o usuário para `verification_url`.
3. Ao receber o aviso `verification.verified`, o servidor confere a assinatura, ignora `event_id` repetido e confirma com `GET /api/v1/verifications/{id}` antes de liberar o usuário.

A chave `sk_` fica só no servidor. Nunca coloque essa chave em código de navegador ou aplicativo.

## Envio de SMS (ativo)

1. A pessoa baixa o **Simvio Completo** no painel (Aparelhos ou Envio de SMS), instala no Android (fora da Play Store), conecta pelo código de pareamento e define como app de SMS padrão. O aparelho fica na tomada, com internet.
2. `consultar_envios` mostra se o plano libera o envio e quantos aparelhos estão prontos para enviar.
3. `enviar_sms` envia um SMS real (avise o usuário antes: a operadora pode cobrar).
4. No servidor do cliente: `POST /api/v1/messages` com `{"to": "+5511987654321", "body": "texto"}`, `Authorization: Bearer sk_...` e `Idempotency-Key` (a mesma chave nunca envia duas vezes). Só celular brasileiro. Consulte com `GET /api/v1/messages/{id}`.
5. Situações: `queued` (na fila), `dispatched` (no aparelho), `sent` (enviado), `delivered` (entregue), `failed` (falhou, com `failure_reason`). Os avisos automáticos `message.sent`, `message.delivered` e `message.failed` trazem `message_id` e `reference`.

Sem aparelho pronto para enviar, a API responde 503 `receiver_unavailable`. Sem plano pago, 402 `plan_limit`. Cada aparelho envia um número máximo de SMS por hora definido pelo plano (Essencial 100, Profissional 200, Agência 300) (429 `rate_limited`): o envio é para mensagens avulsas, como avisos e códigos, não para disparo em massa. O texto do SMS não fica guardado: sai do banco quando o aparelho busca a mensagem.

## Assinatura dos avisos automáticos

O cabeçalho `Simvio-Signature: v1=<hex>` é o HMAC-SHA256 de `${Simvio-Timestamp}.${Simvio-Event-Id}.${corpo bruto}` com o segredo `whsec_`. Compare em tempo constante e recuse carimbo de tempo com mais de 5 minutos de diferença.

## Teste e produção

Teste não conta no limite do plano. Com a permissão de produção desligada na chave de agente, as ferramentas recusam qualquer alteração em produção. Para ligar a produção de uma aplicação, a pessoa usa o painel.

## O que o agente não faz

Excluir organização, revogar aparelho, mudar plano, gerenciar equipe e criar chave de agente são ações feitas só no painel.
