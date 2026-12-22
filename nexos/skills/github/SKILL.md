---
name: github
description: Deixa este computador baixar e trabalhar nos repositórios do GitHub escolhidos no nexos.
argument-hint: [desligar]
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

A pessoa mandou: $ARGUMENTS

1. Rode `node "${CLAUDE_PLUGIN_ROOT}/bin/nexos.mjs" github ligar`. Se ela escreveu "desligar", troque ligar por desligar.
2. Mostre a resposta em uma frase. Ao ligar, lembre: agora é só escolher os repositórios no nexos, em Dev > Projetos.
