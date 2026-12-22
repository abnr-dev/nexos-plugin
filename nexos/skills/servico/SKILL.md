---
name: servico
description: Faz o conector do nexos ligar sozinho junto com esta máquina (serviço no Linux, início do Windows).
argument-hint: "[ligar|desligar]"
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

A pessoa mandou: $ARGUMENTS

Rode `node "${CLAUDE_PLUGIN_ROOT}/bin/nexos.mjs" servico <ligar|desligar>` (sem nada, use ligar) e mostre a resposta em uma frase. Se ela pedir um comando com sudo, mostre o comando para a pessoa rodar; não rode você.
