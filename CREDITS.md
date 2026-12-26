# Creditos

## Modelos 3D

Sao dois regimes diferentes, e a diferenca importa: um dispensa atribuicao, o
outro EXIGE.

### Fuzil — atribuicao obrigatoria

**Ak47, por wburton** — licenciado sob
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).

- Autor: wburton (@wburton95)
- Origem: https://sketchfab.com/3d-models/ak47-831519a097d84e079fd8bc4b15e5b57d
- Alteracoes: convertido pro espaco do viewmodel (escala, orientacao,
  enquadramento), com o pente avulso da animacao de recarga oculto e um
  acabamento feito em shader por cima do material original.

CC BY **obriga** creditar autor, obra, licenca e as alteracoes. Por isso o
credito tambem aparece na tela inicial do jogo: o build de arquivo unico circula
sozinho, longe deste arquivo.

### As outras cinco armas — CC0

**Ultimate Guns Pack by Quaternius via Poly Pizza**

Licenca: CC0 (dominio publico). Uso livre, inclusive comercial, sem exigencia
de atribuicao — o credito aqui e' cortesia, nao obrigacao.

- Autor: Quaternius — https://quaternius.com
- Origem: Poly Pizza — https://poly.pizza

### Personagens (bots, inimigos e o seu corpo) — CC0

**Ultimate Modular Men Pack** e **Ultimate Modular Women Pack**, por
Quaternius — https://quaternius.com/packs/ultimatemodularcharacters.html

Licenca: CC0 (dominio publico), sem exigencia de atribuicao. Os onze `.glb` de
`assets/corpos/` vieram ja' preparados de outro projeto do mesmo autor (o
volei3d): cada personagem em quatro pecas no mesmo esqueleto, geometria
comprimida com meshopt. O jogo junta as pecas numa malha so' ao carregar
(`src/comp/BotBodies.ts`). Sao opcionais: faltando qualquer arquivo, todo mundo
volta pro corpo de caixas.

## Letra

**Anybody**, por Etcetera Type Co — licenciada sob a
[SIL Open Font License 1.1](https://openfontlicense.org), cujo texto acompanha o
arquivo em `assets/fonts/OFL.txt`.

- Origem: https://github.com/Etcetera-Type-Co/Anybody
- Arquivo: recorte latino do pacote npm `@fontsource-variable/anybody` 5.3.1, sem
  alteracao. E' opcional: sem ele, o jogo usa a letra do sistema.

## O resto

Todo o restante do jogo e' gerado por codigo: texturas calculadas em shader, sons
calculados amostra por amostra, cenario, maos, granadas e carga em geometria
escrita a mao. Os nomes, marcas e placas do estaleiro sao inventados.

Bibliotecas: [three.js](https://threejs.org) (MIT), [Vite](https://vite.dev)
(MIT), [TypeScript](https://www.typescriptlang.org) (Apache-2.0).

## Sons

A base e' calculada pelo proprio jogo (`src/som/`) e nao tem credito a dar. Por
cima dela, `assets/sounds/` aceita gravacoes que entram no som de uma arma; hoje
ha' duas:

| arquivo      | usado em                | autor | origem | licenca |
|--------------|-------------------------|-------|--------|---------|
| `rifle.wav`  | disparo do fuzil        | ?     | ?      | ?       |
| `balas.wav`  | capsula batendo no chao | ?     | ?      | ?       |

**ATRIBUICAO PENDENTE.** O repositorio e' publico, entao so' pode ficar aqui
audio redistribuivel — CC0 de preferencia (ver `assets/sounds/README.md`).
Preencha a tabela com a procedencia de cada arquivo, ou remova os dois: sem
arquivo, o tiro volta pro sintetizado e nada quebra.
