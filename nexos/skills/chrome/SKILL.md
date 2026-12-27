---
name: chrome
description: Deixa os agentes do nexos usarem o Google Chrome deste computador quando alguém liberado pede.
argument-hint: [desligar]
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

A pessoa mandou: $ARGUMENTS

1. Rode `node "${CLAUDE_PLUGIN_ROOT}/bin/nexos.mjs" chrome ligar`. Se ela escreveu "desligar", troque ligar por desligar.
2. Mostre a resposta em uma frase. Ao ligar, lembre: o Chrome precisa ter a extensão do Claude (https://claude.com/chrome), com a mesma conta deste Claude Code.
