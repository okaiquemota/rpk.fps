# Servidor de salas

Apresenta quem criou uma sala a quem chegou com o código. **Ele não roda o jogo**: a
partida acontece no navegador de quem criou a sala, e os jogadores se ligam direto uns
aos outros, por WebRTC. O jogo só passa por aqui quando a ligação direta não fecha, o
que acontece em algumas redes de celular e de empresa.

É um Worker da Cloudflare com um Durable Object por sala (`src/index.js`), sem nenhuma
dependência. Não guarda nome, placar nem conversa: só uma chave sorteada por quem criou
a sala, apagada quando ela fecha.

## Rodar na sua máquina

Num terminal, o servidor:

```bash
cd servidor && npx wrangler@4 dev
```

Em outro, o jogo:

```bash
npm run dev
```

Abra duas abas em `http://localhost:5173/?servidor=ws://localhost:8787`, crie a sala numa
e entre com o código na outra. Com `&reserva` no fim do endereço, nada vai direto: tudo
passa pelo servidor, pra conferir esse caminho.

O `?servidor=` só aceita a própria máquina. Se aceitasse qualquer endereço, um link de
convite poderia levar alguém pra um servidor de estranho.

## Publicar

Precisa de uma conta na Cloudflare, e o plano grátis basta.

```bash
cd servidor && npx wrangler@4 login
```

```bash
cd servidor && npx wrangler@4 deploy
```

O segundo comando termina mostrando o endereço. Troque `https` por `wss` e ponha em
`REDE.servidor`, em `src/config.ts`. Com esse campo vazio o menu não mostra "Jogar com
amigos", e o resto do jogo segue igual.

O site que pode abrir sala fica em `ORIGENS`, no `wrangler.jsonc`: mudou o endereço do
jogo, mude ali também.

## Quanto cabe no plano grátis

São 100 mil pedidos de Durable Object por dia, e cada 20 mensagens que chegam contam como
um. A cota é da conta inteira: outro projeto seu que use Durable Objects divide a mesma.
Medido com três pessoas numa partida:

| Ligação | Pedidos por hora |
|---|---|
| Direta | uns 50 |
| As duas visitas pela reserva | uns 17 mil |

No plano grátis, passar do limite não cobra nada: as salas param de funcionar até a
meia-noite UTC (21h em Brasília).

## Limites da sala

- Dez pessoas: quem criou e mais nove.
- Quem criou caiu? A sala espera 25 segundos por ele antes de fechar. Quem saiu por
  querer, ou fechou a página, fecha a sala na hora.
- Mensagem demais por segundo, ou grande demais, derruba a ligação de quem mandou.
