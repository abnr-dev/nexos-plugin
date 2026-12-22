---
name: conectar
description: Conecta o Claude Code deste computador ao nexos com o endereço e o código que a tela do nexos mostra.
argument-hint: <endereço> <código> [--github]
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

A pessoa mandou: $ARGUMENTS

1. Se faltar o endereço ou o código, explique onde pegar (no nexos: Agentes e IAs > Conectar Claude) e pare.
2. Rode `node "${CLAUDE_PLUGIN_ROOT}/bin/nexos.mjs" conectar <endereço> <código>`, com os dois entre aspas. Se a pessoa escreveu `--github`, coloque `--github` no fim; se não escreveu, não coloque.
3. Mostre a resposta do comando em uma frase. Se falhar, diga o motivo que ele escreveu e o próximo passo.
