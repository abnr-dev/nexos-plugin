# Plugin do nexos para o Claude Code

Liga o Claude Code do seu computador (ou de um VPS) aos agentes do nexos. Precisa do Node 22 ou mais novo e do Claude Code logado.

1. No Claude Code: `/plugin marketplace add abnr-dev/nexos-plugin` e `/plugin install nexos@nexos`.
2. No nexos, abra **Agentes e IAs > Conectar Claude** e copie o comando com o código.
3. Cole no Claude Code: `/nexos:conectar <endereço> <código>`.

O conector fica ligado em segundo plano e volta sozinho quando você abre o Claude Code. Para mais de uma conta, rode
`node nexos/bin/nexos.mjs conectar <endereço> <código> --nome "Claude 2" --conta <pasta de configuração da outra conta>`.

**Atualizações.** O plugin se atualiza sozinho: quando sai versão nova, o conector a baixa deste repositório pelo Claude Code e troca de
versão quando não há nada rodando. Se não conseguir, o nexos mostra o comando. Para não atualizar sozinho:
`node nexos/bin/nexos.mjs atualizar desligar`.

**O que ele pode fazer aqui.** No chat, o Claude só escreve: roda sem ferramentas, fora dos seus projetos. Para os cards de
desenvolvimento, escolha um dos caminhos:

- **GitHub:** rode `/nexos:github` uma vez. Este computador passa a baixar os repositórios que o time escolher no nexos. Cada
  acesso usa um token de uma hora, só daquele repositório, que não fica gravado. A branch só vai para o GitHub quando alguém
  clica em **Abrir pull request**; ninguém junta nada sozinho.
- **Pasta deste computador:** libere com `/nexos:projeto <nome curto>`. O trabalho acontece numa cópia separada, com commit
  local e sem push.

O token da conexão fica em `~/.nexos/config.json`.

**O que roda num card.** Só na cópia dele: ler e editar os arquivos, `git status`, `diff`, `log` e `show`, e os testes do projeto
(`npm test`, `npm run typecheck`, `lint` e `build`, `npx tsc`, `tsx --test`, `vitest run`, `jest`, `eslint` e `node --test`; com pnpm e
yarn também). O time pode liberar outros comandos do `package.json` nos ajustes do projeto, menos os que têm deploy, publish ou
release no nome. O `npx` nunca baixa nada: só usa o que o projeto já instalou.

**Os prints de um card.** A cópia não tem o banco nem as chaves do projeto. Quando a parte que mudou não aparece por isso, o Claude
monta a tela com dados de exemplo só para os prints. Isso é desfeito em seguida e nunca entra no commit.

**O Google Chrome deste computador.** Desligado até você rodar `/nexos:chrome`. Precisa da extensão do Claude
(https://claude.com/chrome) com a mesma conta do Claude Code. Só você pode pedir, até escolher outras pessoas em **Agentes e IAs**.
Ler páginas é direto. Clicar e preencher espera a confirmação de quem pediu. Cada passo é conferido antes por `guarda.mjs`: só os
sites do pedido, nunca o próprio nexos. Para desligar: `/nexos:chrome desligar`.
