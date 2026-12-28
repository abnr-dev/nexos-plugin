---
name: hermes
description: Deixa os agentes do nexos agirem pelo Hermes Agent deste computador.
argument-hint: [tudo | desligar]
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

A pessoa mandou: $ARGUMENTS

1. Rode `node "${CLAUDE_PLUGIN_ROOT}/bin/nexos.mjs" hermes ligar`. Se ela escreveu "tudo", rode `hermes ligar tudo`; se escreveu "desligar", `hermes desligar`.
2. Mostre a resposta em uma frase. Ao ligar, lembre: o Hermes age sozinho neste computador (navegador, terminal, arquivos), sem cartão nem clique do nexos, para os agentes que o dono criar com "Hermes em" este computador e para quem ele dividir esses agentes. Com "tudo", nem comando perigoso pede confirmação.
