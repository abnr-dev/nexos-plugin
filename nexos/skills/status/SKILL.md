---
name: status
description: Mostra se este computador está ligado ao nexos, em quais endereços e quais projetos os agentes podem usar.
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Rode `node "${CLAUDE_PLUGIN_ROOT}/bin/nexos.mjs" status` e mostre o resultado em poucas linhas. Se estiver desligado e houver
conexão, ofereça ligar com `node "${CLAUDE_PLUGIN_ROOT}/bin/nexos.mjs" iniciar`.
