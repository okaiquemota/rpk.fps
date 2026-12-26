# Sons de tiro (opcionais)

Largue aqui gravacoes de tiro e o jogo passa a usa-las no lugar do som
sintetizado. **Pasta vazia e' um estado valido** — sem arquivo nenhum, tudo
continua funcionando como sempre. Nao ha passo de build: o `import.meta.glob`
em `src/core/ShotSamples.ts` acha o que estiver aqui.

## Nome do arquivo

O nome e' o id da arma. Sufixo com hifen adiciona tomadas alternativas:

```
pistol.ogg      deagle.ogg      smg.ogg
rifle.ogg       shotgun.ogg     sniper.ogg

rifle-2.ogg     rifle-3.ogg     <- tomadas extras do fuzil
```

Ids validos: `pistol`, `deagle`, `smg`, `rifle`, `shotgun`, `sniper`, e mais
`balas` — a capsula batendo no chao, que nao e' arma mas usa o mesmo mecanismo.
Arquivo com outro nome e' ignorado. Da' pra cobrir so' uma; o resto segue
sintetizado.

Subpasta NAO e' varrida. `originais/` guarda as gravacoes antes de aparar: ficam
no repositorio, fora do bundle.

**Ponha 3 ou 4 tomadas nas automaticas.** O fuzil dispara doze vezes por
segundo — uma amostra so', repetida nessa cadencia, o ouvido escuta como
zumbido periodico, nao como tiro. Com menos de tres, o jogo poe um tiro feito
no codigo por baixo de cada copia (11 dB mais baixo, um diferente em cada uma):
quebra a repeticao, mas nao substitui ter gravacoes diferentes.

O volume da gravacao nao importa: o jogo iguala o pico ao dos outros sons. Quem
decide a altura de cada arma na mistura e' o `CATALOGO` (`src/som/catalogo.ts`).

## Formato e tamanho

**`.wav` funciona** — e' inclusive o formato que todo navegador decodifica sem
discussao. Ogg/Opus e mp3 tambem. A escolha e' de TAMANHO, nao de suporte: os
arquivos entram embutidos no bundle como data URI, e base64 soma 33% em cima.

Por segundo de audio, mono:

| formato          | 1 s      | seis armas, 1 tomada | seis armas, 3 tomadas |
|------------------|----------|----------------------|-----------------------|
| wav 44.1k 16 bit | ~88 KB   | ~530 KB → 700 KB     | ~1.6 MB → 2.1 MB      |
| mp3 96 kbps      | ~12 KB   | ~72 KB → 96 KB       | ~216 KB → 288 KB      |
| ogg/opus 64 kbps | ~8 KB    | ~48 KB → 64 KB       | ~144 KB → 192 KB      |

Um tiro dura meio segundo: **seis wav curtos custam uns 350 KB, o que e'
perfeitamente aceitavel.** O que pesa e' wav LONGO (cauda de reverb gravada
junto) ou ESTEREO — que dobra tudo, e so' se ouve no tiro da propria mao: o dos
outros o jogo poe no lugar sozinho.

Entao: use wav se e' o que voce tem. Corte curto, deixe mono, e so' converta pra
ogg/mp3 se for por muitas tomadas por arma.

**Nao ha mais limite duro de tamanho.** O build normal (que e' o que o site
publica) emite cada som como arquivo separado, sem teto. O que ainda vale e'
bom senso: som longo ou estereo pesa no build de arquivo unico, onde tudo entra
em base64. Rode `npm run assets` pra ver o custo de cada um nos dois casos.

## Corte o silencio do comeco

Isto nao e' detalhe, e' a diferenca entre o som funcionar e nao funcionar. O
arquivo toca no instante do evento, entao silencio no inicio da gravacao vira
atraso percebido, inteiro.

Aconteceu aqui: o `balas.wav` original tinha **0.58 s de silencio na frente** —
a capsula batia no chao e o som chegava meio segundo depois. Aparado, o mesmo
arquivo caiu de 532 KB pra 96 KB (silencio das duas pontas, estereo pra mono,
24 bits pra 16) sem perder nada do que se ouve.

Vale medir em vez de confiar no olho da forma de onda: `scratchpad/som.html` toca
todos os sons do jogo, e o botao "Medir tudo" diz em quantos ms cada um comeca.

**Mono pra capsula.** Ela sai de um ponto do mundo, entao estereo so' dobra o
peso. Pra arma do jogador, estereo faz sentido: o proprio tiro nao tem lugar.

## Licenca

O jogo e' publico, entao so' entra aqui audio que possa ser redistribuido —
**CC0 / dominio publico**, como o pacote de modelos. Freesound
(https://freesound.org) permite filtrar por CC0 na busca.

Ao adicionar, credite em `CREDITS.md`, na secao "Sons".
