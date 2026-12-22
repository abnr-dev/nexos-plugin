# Plugin do nexos para o Claude Code

Liga o Claude Code do seu computador (ou de um VPS) aos agentes do nexos. Precisa do Node 22 ou mais novo e do Claude Code logado.

1. No Claude Code: `/plugin marketplace add abnr-dev/nexos-plugin` e `/plugin install nexos@nexos`.
2. No nexos, abra **Agentes e IAs > Conectar Claude** e copie o comando com o código.
3. Cole no Claude Code: `/nexos:conectar <endereço> <código>`.

O conector fica ligado em segundo plano e volta sozinho quando você abre o Claude Code. Para mais de uma conta, rode
`node nexos/bin/nexos.mjs conectar <endereço> <código> --nome "Claude 2" --conta <pasta de configuração da outra conta>`.

**O que ele pode fazer aqui.** No chat, o Claude só escreve: roda sem ferramentas, fora dos seus projetos. Para os cards de
desenvolvimento, você libera cada repositório com `nexos.mjs projeto <chave> <pasta>`; o trabalho acontece numa cópia
separada (git worktree), com commit local e sem push. O token fica em `~/.nexos/config.json`.
