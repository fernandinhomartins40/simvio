# Simvio — imagens para Google Play

Pacote atualizado em 9 de novembro de 2026, em português do Brasil. Sete PNGs finais em `prontos-upload/`; visão conjunta em `previa.png`.

## Arquivos de publicação

| Arquivo | Dimensões | Conteúdo |
| --- | --- | --- |
| `01-icone-512x512.png` | 512 × 512 | Símbolo oficial sobre petróleo |
| `02-banner-1024x500.png` | 1024 × 500 | Marca oficial e “Confirme números de celular por SMS.” |
| `03-conectar-1080x1920.png` | 1080 × 1920 | Pareamento com o endereço de produção |
| `04-ativacao-1080x1920.png` | 1080 × 1920 | Divulgação do uso do SMS e botão de consentimento |
| `05-inicio-1080x1920.png` | 1080 × 1920 | Todos os indicadores verdes, incluindo “App de SMS padrão” |
| `06-atividade-1080x1920.png` | 1080 × 1920 | Registro real do pareamento e do SMS de teste |
| `07-ajustes-1080x1920.png` | 1080 × 1920 | Versão 1.0.0 e “Política de privacidade” |

Use as cinco peças de telas na ordem numérica. O ícone é PNG RGBA e tem menos de 1 MB; os demais arquivos são PNG RGB. Todos incluem perfil sRGB. O relatório `revisao/validacao-tecnica.json` confirma dimensões, modo, tamanho e pacote completo.

## Origem do app

Capturas do app Android nativo, **release assinado**, versão 1.0.0, código 6. Origem: [run 42504032760](https://github.com/fernandinhomartins40/simvio/actions/runs/42504032760), commit `d6d86c2b452153c5831c2564e94ecc783e08c7e3`, concluído em 8 de novembro de 2026. Confirmado como último run bem-sucedido do workflow no momento da captura.

O workflow guarda somente o AAB como artefato, baixado com `gh run download`. O APK assinado foi baixado da release publicada pelo mesmo run às 17:17:46 UTC. A assinatura foi validada com `apksigner`; o aplicativo instalado não possui flag de debug. Nenhuma compilação local ou na VPS foi executada.

SHA-256 do APK: `b448b18e735473e6f422b6ead712c6e2df44fbbd574ce25d0635e30e628102d0`.

## Capturas e validação em produção

Emulador Android 35 com janela visível, resolução de captura 1080 × 1920, idioma/região `pt-BR` e fuso `America/Sao_Paulo`. Densidade 360 na tela Conectar e 320 nas demais, para acomodar a divulgação e os indicadores. Relógio e ícones do sistema foram ocultados pelo comando nativo `cmd statusbar send-disable-flag system-icons clock notification-icons`; não há barra de debug nem retoque de texto da interface.

O código temporário foi fornecido pelo responsável pela conta de revisão e usado uma vez no APK. O app foi pareado com `https://simvio.com.br/api`, definido como app de SMS padrão e teve a linha validada pela produção. Números brasileiros fictícios: linha `+55 11 90000-0000` e origem do teste `+55 11 90000-0001`. O SMS foi entregue pelo console com `adb emu sms send`, usando a mensagem exata exibida pelo fluxo nativo. Nenhum SMS foi enviado a uma operadora física.

O Início mostra Internet, App de SMS padrão, Linha validada, Fila de envio e Bateria em verde. A exceção de otimização de bateria foi configurada apenas para esse app no emulador. Atividade contém os eventos reais de conexão e teste, com horário brasileiro. Ajustes contém a política de privacidade e a versão do release, sem o antigo controle de troca do app de SMS padrão.

A ativação foi capturada no fluxo real da atividade principal com o aparelho conectado. Para recapturá-la após a validação, o papel de SMS foi retirado temporariamente no emulador e depois restaurado pelo seletor nativo. O teste e o vínculo com a produção permaneceram reais. Não houve mocks, API de demonstração, preenchimento artificial do estado interno ou alteração do APK.

As capturas integrais estão em `capturas-reais/01-conectar.png`, `02-ativacao.png`, `03-inicio-release.png`, `04-atividade-release.png` e `05-ajustes-release.png`. Somente esses arquivos participam da exportação atual. Falhas transitórias de renderização e alertas do Android foram resolvidos antes das capturas finais e não constam nas peças.

## ImageGen e marca oficial

Cada uma das cinco artes de telas foi gerada pela ferramenta integrada ImageGen com seu print atual e a arte da sessão de 7 de novembro como referência de estilo: petróleo, título branco grande, print central e legenda no rodapé. Os prompts e entradas estão em `reproducao/imagegen-prints-2026-11-09.json`. As saídas integrais estão em `originais-gerados/2026-11-09-*-imagegen.png`.

Depois da geração, a região inteira da interface recebeu novamente o raster original do print, reduzido proporcionalmente. Isso preserva os textos, botões, dados e a marca real do app sem depender da interpretação do ImageGen. Não há interfaces desenhadas pela IA nos PNGs finais.

Ícone e banner são determinísticos, montados com `01_IDENTIDADE_VISUAL/01-simbolo-branco-lima.png` e `02-logo-branco-lima.png`. Só foi removida margem praticamente transparente; forma, cores e proporções da marca foram preservadas. Paleta: petróleo `#073E42`, lima `#C6F36A`, mineral `#F3F7F3`. Nenhum material histórico foi utilizado. O banner usa tipografia Segoe UI do Windows.

## Reprodução

Com Python e Pillow, na raiz do projeto:

```powershell
python 05_PLAY_STORE/reproducao/exportar.py
python 05_PLAY_STORE/reproducao/empacotar.py
```

O primeiro comando gera os sete PNGs, a prévia e o relatório. O segundo cria o ZIP e recusa pacotes incompletos. Reexportar não inicia emulador, ADB, navegador ou servidor. As artes e capturas anteriores não são usadas; o material substituído foi preservado em `output/play-store/2026-11-09/anteriores/`.

## Encerramento

Foi tocado “Desconectar este aparelho”, seguido de “Desconectar” na confirmação. O retorno à tela Conectar foi verificado, liberando o vínculo da conta de revisão. Evidência em `revisao/desconectado-2026-11-09.png`.

Não houve login do assistente no navegador: o responsável forneceu apenas o código temporário. Nenhuma senha foi recebida, gravada ou alterada; não foi aberta sessão autenticada de navegador pelo assistente.

Emulador, QEMU, ADB, netsimd e crashpad iniciados nesta sessão foram encerrados. Nenhum daemon Gradle ou servidor Python/Node foi iniciado. Navegadores normais, Docker e serviços de outros projetos foram preservados. O resultado final de `tasklist` está em `revisao/processos-2026-11-09.txt`. Nenhum commit foi feito.
