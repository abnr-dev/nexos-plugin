---
name: projeto
description: Libera um repositório deste computador para o nexos rodar cards de desenvolvimento nele.
argument-hint: <nome curto> [pasta]
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

A pessoa mandou: $ARGUMENTS

1. O primeiro valor é o nome curto do projeto. O segundo é a pasta do repositório; sem ele, use a pasta em que esta sessão está aberta.
2. Rode `node "${CLAUDE_PLUGIN_ROOT}/bin/nexos.mjs" projeto <nome> <pasta>`, com os dois entre aspas.
3. Mostre a resposta em uma frase e lembre: agora é só escolher este projeto no nexos, em Desenvolvimento > Projetos.
