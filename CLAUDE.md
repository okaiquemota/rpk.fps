# Notas para o Claude Code

FPS de arena em TypeScript + Three.js + Vite. Projeto pessoal, sem framework de
jogo: tudo escrito a mao.

## Comandos

- `npm run dev` — servidor de desenvolvimento
- `npm run typecheck` — `tsc --noEmit`, roda em segundos
- `npm run build` — typecheck + `dist/`, que e' o que o GitHub Pages publica
- `npm run build:single` — o jogo inteiro num HTML so' (ver "Dois builds")
- `npm run assets` — quanto cada asset pesa nos dois builds

**Sempre rode `npm run typecheck` antes de considerar uma mudanca pronta.** O
`strict` esta' ligado, junto com `noUnusedLocals` e `noUnusedParameters`.

## Convencoes

- Comentarios em **portugues**, e o codigo-fonte inteiro sem acento.
- **Na tela o texto sai acentuado**, e quem acentua e' o `pt()` (`src/ui/texto.ts`),
  palavra por palavra, por uma tabela. `el()` e `escrever()` ja' passam por ele.
  Palavra que muda de sentido com o acento fica fora da tabela e usa o jeito dos
  comentarios, apostrofo depois da vogal final: `"e'"` sai como "é". Palavra
  nova na interface: confira se ela esta' em `ACENTOS`.
- Numero de balanceamento vai em `src/config.ts`, `WEAPON_DEFS` ou `ENEMY_DEFS`.
  Volume de som, em `CATALOGO`. Nao espalhe constante magica no meio da logica.
- Quase nada de asset externo: textura sai de shader, som sai de conta, geometria
  sai de codigo. O que e' arquivo (ver `CREDITS.md`) e' **opcional**: sem os modelos
  de arma volta a arma de caixas, sem os corpos volta o boneco de caixas, sem
  gravacao o tiro e' feito aqui, sem a letra vale a do sistema. Nao introduza
  dependencia de asset que quebre o jogo.
- Efeito visual usa pool pre-alocado. Nada de mesh, material ou textura nova
  dentro do laco de jogo.
- Material, geometria ou modo novo entra no aquecimento (`Game.warmupShaders`).
- Nome, mapa, time, marca e desenho sao ORIGINAIS. O genero e' tatico; nao copie
  nome, mapa, som nem visual de jogo existente.

## Mapa do codigo

Cada arquivo abre com um comentario que diz o papel dele e o que ja' deu errado ali.
Leia o do arquivo antes de mexer; aqui fica so' o caminho.

| pasta | o que mora la' |
|---|---|
| `src/core/` | `Game` (liga tudo), `Pos` (o quadro: HDR, brilho, oclusao, nevoa, cor), `Fluidez` (resolucao que se ajusta), `gpu`, `Vitrine` (cenario vivo do menu), `Ritmo` (camera lenta), `Audio` (o vocabulario do som), `gltf`, `Input`, `math` (caixas e raios), `formas` (peca pequena com cor no vertice), `pontos` (fisica do que cai solto) |
| `src/world/` | `Level` (ceu, sol, arranjos, colisao), `TacticalMap` (a grade do jogo) e quem veste ela: `Estaleiro`, `fachadas`, `pecas`, `sinais`; `Arena`, `Campo`; `Obra` + `Materiais` (funde pecas), `forno` + `receitas` (texturas), `luz` (luz indireta), `ceu`, `Pele` (a face que se ve'), `NavGrid`, `Physics`, `Pickups`, `miudezas` |
| `src/player/` | `Player`, `Stats` (melhorias), `CorpoDoJogador` (a sombra dele em vida, o corpo na morte), `CameraDaMorte` |
| `src/weapons/` | regras: `WeaponDefs`, `Weapon`, `Combat`. Na mao: `ViewModel`, `WeaponModels`, `vestidas`, `acabamento`, `empunhaduras`, `gestos`, `mao`, `bracos`, `WeaponAnimator`, `armaDeCaixas`. No mundo: `armasDeFora`, `pegadas` |
| `src/enemies/` | `EnemyTypes`, `Enemy`, `EnemyManager`, `EnemyBodies`, `Projectile` |
| `src/comp/` | `Competitive` (a partida), `Online` (a partida com gente de longe), `Bot`, `plano` (rotas, postos, esconderijos), `arremesso`, `Grenades`, `BotBodies`, `Figura` (o combatente visto de fora), `silhueta` (onde a bala pega nele), `Boneco` (a queda), `Carga` |
| `src/fx/` | `Effects` e uma familia por arquivo (tabela no topo dele) |
| `src/som/` | `catalogo` (a mesa), `tiros`, `batidas`, `vozes`, `porto`, `banda`, `dsp`, `Fundicao` + `forja`, `Mesa`, `Musica`, `Ambiente` |
| `src/rede/` | `Rede` (servidor de salas, ligacao direta e reserva), `Fio` (recado que nao se perde), `conversa` (o que se pode dizer), `retrato` (onde esta' cada um), `Compasso` (aba escondida) |
| `src/ui/` | `HUD`, `CompHUD`, `Placar`, `Screens` + `Ajustes`, `Sala`, `Perfil`, `mira`, `icones`, `weaponIcons`, `texto`, `fonte`, `Minimap`, `Compass`, `WorldMarkers`, `PerfMeter`; `hud.css`, `menu.css` |

O servidor de salas mora fora do jogo, em `servidor/` (Cloudflare; o README de la' diz como rodar e publicar).

### Paginas de conferencia (`scratchpad/`, com `npm run dev`)

`texturas` (as superficies do forno), `figurinhas` (poeira, fogo, buracos),
`ilhas?arma=pistol` (o numero de cada peca solta de um `.glb`),
`empunhadura?arma=smg&gesto=recarga&t=0.4` (mao, mira e gesto, do olho e de fora),
`maos`, `pegadas` (onde a mao pega, em grade de centimetros), `corpos` (o elenco),
`inspecionarModelo`, `traceIcons`, `recoil` e `som` (todos os sons, com lugar e parede;
"Medir tudo" escreve pico e atraso de cada um).

## Onde mexer em cada coisa

- **Balanceamento** de arma: `WEAPON_DEFS`. De inimigo: `ENEMY_DEFS`. Do resto:
  `src/config.ts`.
- **Arma nova.** So' `WEAPON_DEFS` (mais `WEAPON_ORDER`) e o icone em `SHAPES` sao
  obrigatorios: o item no chao e o desbloqueio saem do `unlockWave`, e o que faltar
  cai num padrao. Pra ela ficar inteira:
  `SPECS` (o modelo), a receita em `vestidas` (pecas que se mexem e acabamento),
  `EMPUNHADURAS` (quadril, linha de mira, maos, recarga, janela de ejecao),
  `PEGADAS` e `COMPRIMENTO` (como os outros a veem), `ESTOJOS` (`fx/capsulas`),
  `DISPAROS` (`som/tiros`) com a ficha `tiro-<id>` no `CATALOGO`, e a `LOJA` do
  `CompHUD` se ela for a venda. O aquecimento ja' mostra todos os rigs.
- **HUD:** a marcacao e' montada em `HUD.ts` e `CompHUD.ts`, junto de quem a atualiza;
  o `index.html` so' tem os lugares. Setter compara antes de escrever: roda todo quadro.
- **Melhoria entre ondas:** uma entrada em `UPGRADES` (`Stats.ts`) mexendo num campo de
  `Stats`; quem consome ja' esta' ligado. Temperos de onda: `MODIFIERS`.
- **Ajuste novo:** o campo em `Settings` (`Screens.ts`) e a linha em `Ajustes.ts`. Mudou o SENTIDO
  de um valor que ja' fica salvo? Suba `VERSAO` e converta em `atualizar`, senao quem ja' joga
  acorda com outra mira.
- **Som novo:** uma ficha em `CATALOGO` e um metodo em `AudioManager` (`core/Audio.ts`).
- **Superficie nova:** uma receita em `receitas.ts`. **Peca de cenario:** `pecas.ts`.
- **Modo novo:** `GameMode` (`Game.ts`), arranjo no `Level`, entrada em `MODOS`
  (`Screens.ts`), cena na `Vitrine` e lugar no aquecimento.
- Numero de dano e vida do inimigo na tela: `WorldMarkers`. Seta de dano:
  `HUD.showHitDirection`.

## A imagem

`src/core/Pos.ts` desenha o quadro inteiro num alvo HDR (a luz pode passar de 1) e so' no
fim vira imagem de tela. E' o que permite o brilho vazar de sol, clarao e faisca, o canto
escurecer, a borda sair suave e a cor ser ajustada de uma vez.

- **Todo nivel passa pelo mesmo caminho, inclusive o baixo.** O three compila um programa
  pra quem desenha direto na tela e outro pra quem desenha num alvo: com dois caminhos,
  trocar de qualidade no meio da partida recompilaria tudo. O que cada nivel liga esta' em
  `QUALIDADES` (`config.ts`). Uma excecao mora ali: a sombra da arma na mao muda o programa,
  entao ela fica LIGADA durante o aquecimento em qualquer nivel.
- **A arma e' desenhada depois da oclusao**, em cena e camera proprias, no mesmo alvo.
  Senao o canto escuro do muro sairia por cima dela.
- `ShaderMaterial` cru que desenha no mundo precisa de `#include <tonemapping_fragment>` e
  `<colorspace_fragment>`. Os passes do `Pos` nao: neles quem faz o tom e' o ultimo.
- **`Fluidez`** encolhe a area usada do alvo quando o quadro atrasa (sem realocar nada) e
  devolve devagar. Se encolher nao adiantou, devolve tudo: o problema nao era pixel, e
  imagem borrada sem ganho e' so' perda.
- Sem GPU (`gpu.ts`) o jogo nasce em qualidade baixa e 50% de resolucao.

### Dentro da fumaca

Os tufos da granada somem perto do olho, senao tapariam a mira. Resultado: quem estava
dentro da nuvem via a rua inteira por cima deles, com os bots cegos. A primeira solucao
foi um veu cinza no HUD, que lavava vida e municao e era igual pra todo lado. Hoje e' nevoa
no MUNDO (`FRAG_NEVOA`): o raio anda do olho ate' a profundidade da cena.

- **A distancia em que o vulto some e' regra de jogo.** `NEVOA.densa` tem que concordar com
  `GRENADES.smokeTouch`, que e' ate' onde o bot ve' la' dentro. Medido: a 1.2 m os dois se
  veem, a 1.8 m quase nada, a 2.6 m ninguem.
- **Parede segura a fumaca** (`alcanca`): sem isso ela cegava quem estava do outro lado do muro.
- O clarao do proprio tiro acende a nuvem por dentro, mas FRACO perto do olho: em forca
  cheia, uma automatica virava estroboscopio de tela branca.
- O alvo da cena tem profundidade sempre, e ela so' e' copiada (`resolveDepthBuffer`) no
  quadro que precisa.

## O mundo

### A grade e' o jogo, o vestido vem por cima

`TacticalMap` e' uma grade de texto (celula de 2 m), e dela saem colisao, areas, regioes e a
navegacao dos bots. `Estaleiro` da' DONO a cada celula de muro (armazem, navio, galpao...) e
veste as paredes. **Nada do vestido muda rota, posto ou linha de tiro**, e nada passa de 14 cm
da linha da parede: a bala e o corpo param nela, e o que se ve' tem que concordar.

Mexeu na grade ou nos postos? Confira por script: zero pares de celulas de base com visada
entre si, todas as celulas andaveis conectadas, cada posto de `HOLDS` enxergando o que
segura (do olho a 1.66 m ate' o ponto a 1 m, com 0.4 m de folga dos lados) e cada lance de
`ROTAS` chegando no alvo com a fisica da granada.

- `level.colliders` para bala, granada e gente; `level.paraCorpo` soma o que so' segura
  gente (a beira do cais: granada cai na agua, voce nao).
- Cada caixa diz do que e' feita (`casca`): e' dela que saem poeira, som de passo e de tiro.
- **Marca de tiro nao vai na caixa, vai na `Pele`**, a face que se ve'. A chapa do conteiner
  fica 5 cm pra dentro da caixa e o pilar 10 cm pra fora: a marca sumia num e boiava no outro.
- `Obra` funde milhares de pecas numa malha por material. Peca nova nao custa desenho.
- `rayAABB` devolve -1 se a origem esta' DENTRO da caixa. E' de proposito: sem isso, atirar
  colado na parede dava t=0 e engolia o tiro.

### Superficie: o forno

`forno.ts` calcula cada textura num shader, na tela de carregamento. A receita descreve
FORMA (altura em metros), cor, aspereza e metal no mesmo lugar, e o relevo sai da altura.
A versao anterior deduzia o relevo da cor, e mancha escura virava buraco.

- Todo ruido e' periodico, senao a emenda aparece.
- A UV e' medida em METROS (`Obra` cuida disso): sem isso um bloco de 10 m e um de 2 m
  mostram uma repeticao cada, e tudo le' como bloco pintado.
- Albedo e' de verdade: concreto velho devolve 30%, tijolo 15%. Escuro demais, a sombra vira
  noite por mais luz ambiente que se ponha.
- **Superficie pintada guarda duas camadas separadas**: quanta tinta ha' ali, e o que
  aparece por baixo dela. A cor da tinta vem do vertice, entao uma chapa so' veste o galpao
  azul e o conteiner vermelho. Misturadas numa textura so', a ferrugem era multiplicada
  por azul, e ao longe cada mancha ganhava um halo branco.
- Mancha grande e' o que mais denuncia repeticao; grao fino nao denuncia.
- Peca pequena feita em codigo so' parece objeto com quina CHANFRADA (`chanfrada`, em
  `formas.ts`): e' a quina que pega a luz sozinha.

### Luz

So' o sol e' luz ao vivo. O ceu, o que rebate das paredes e as luminarias sao calculados UMA
vez na carga (`luz.ts`) e guardados no vertice, pro cenario, e numa carta de luz, pra quem
se mexe (`luzDoLugar`, e `luzNaMao` pra arma). E' por isso que o chao ao lado do casco
vermelho e' avermelhado e que a arma escurece dentro do galpao.

- `SUN_DIR` e' a unica fonte da direcao do sol: luz, disco no ceu, environment, rebatido.
- O environment vem do proprio ceu. Com o `RoomEnvironment` do three, o conteiner ao sol
  refletia uma sala fechada. Cena nova sem `environment` deixa metal preto.
- Cada arranjo (arena, arena vazia do campo de tiro, estaleiro) tem a sua carta.
- **Lampada tambem rebate** (`Cozinha.acender`): sem isso, face virada pra longe dos refletores
  do galpao saia preta. E vertice enterrado em outra peca nunca reparte a conta dele com os
  vizinhos: eram riscos pretos nas quinas de tudo que e' de madeira.
- **A caixa da sombra e' justa no mapa, e a folga vai na NORMAL.** O `bias` fixo antigo valia
  11 cm: a sombra comecava longe do pe' e todo mundo flutuava.
- Intensidade de luz no three e' fisica (~pi vezes a do modo antigo).

### Fotos

Em (0, y, 0) da arena fica o nucleo elevado, e a camera nasce DENTRO do bloco: perdi meia
duzia de capturas investigando um "teto". Use o `playerStart` ou um canto e mire com
`yaw = Math.atan2(x - alvoX, z - alvoZ)`.

## Desempenho

O jogo nao e' pesado de geometria: 57 a 85 desenhos e 150 a 430 mil triangulos por quadro,
sombra incluida (na qualidade baixa; as outras somam os passes do `Pos`). O `update` custa
1.3 ms em media numa rodada de 5 contra 5 (p99 2.5). Se o fps estiver ruim, o gargalo e' **por
pixel**: resolucao, suavizacao, sombra, oclusao.

**A primeira pergunta nao e' sobre o jogo: e' quem esta' desenhando.** O F3 mostra o nome do
renderizador e acende em vermelho quando o navegador caiu pra software. Isso ja' aconteceu
aqui: 13 fps com a aceleracao de hardware desligada, e uma rodada inteira de otimizacao
errada (sombra e metade das luzes removidas) por um problema que nao estava no jogo.

Alavancas, da mais forte pra mais fraca: resolucao (o custo cresce com a AREA: 70% sao 49%
dos pixels), nivel grafico, contagem de luzes. **Luz apagada nao e' de graca**: ela segue no
laco do shader, em cada pixel de cada material.

Dos 1.3 ms do `update`, 74% sao animacao de corpo. E' o primeiro lugar pra mexer se um dia a
CPU pesar.

## Armas na mao

Do arquivo ate' a tela, em ordem:

1. `WeaponModels` abre o `.glb`, gira, escala e centra (`SPECS`). A escala NAO e' fator fixo:
   sai de um comprimento alvo em metros, porque o pacote nao mantem proporcao entre armas.
2. `vestidas` separa o modelo em ILHAS (grupos de triangulos que nao encostam em mais nada) e
   da' nome as que se mexem: ferrolho, pente, bomba, cao, gatilho. Se o arquivo mudar e a
   contagem nao bater, a arma aparece inteira com as pecas paradas.
3. `acabamento` mede a distancia de cada ponto ate' a quina viva, e o shader desenha
   chanfro, desgaste e grao do material, sem um triangulo a mais.
4. `empunhaduras` diz onde a arma descansa, por onde passa a linha de mira, onde cada mao
   fecha e o que as duas fazem na recarga e depois do tiro.
5. `mao` esculpe a mao por formula, uma malha por pose; `bracos` poe ela na arma e liga o
   pulso ao cotovelo; `ViewModel` junta tudo por quadro.

**A mira nao se ajusta no olho.** `mira: { alca, massa, olho }` sao os dois pontos da linha de
visada, medidos no rig, e a distancia do olho a alca. `resolverMira` deita essa linha no eixo
da camera: posicao e inclinacao saem da conta. So' o fuzil, que tem esqueleto e animacao
propria, usa o jeito antigo (`offset` + `adsOffset` em `SPECS`), calibrado assim:

- meca a posicao MEDIA do ferro em NDC num ciclo inteiro do `idle` (4.17 s): a pose
  instantanea oscila, e corrigir por ela e' corrigir o ruido;
- meca a derivada do NDC em relacao ao `adsOffset` (2.31 de y e 1.30 de x por metro);
- a correcao e' `-media / derivada`. Resultado: (0.0001, -0.0006).

A massa cai no centro e a alca fica 1.7 cm abaixo: juntar as duas pediria inclinar o cano 8
graus. E mexer no `offset` do fuzil desloca a mira junto, porque o `adsOffset` soma por cima.

**Aproximar a arma nao e' mexer so' no Z.** Ela fica fora do eixo da camera: encurtando so' a
profundidade ela SAI pelo canto em vez de crescer. Encolha o vetor camera->arma inteiro.

**A recarga e' uma tabela.** `Sequencia` tem trilhas em fracao do tempo: a pose da arma, em
que POSTO cada mao esta', o que cada peca anda, quando ela some, e os sons. Posto `com` uma
peca acompanha a peca; `leva` e' o contrario, a peca vai na mao. O tempo total e' sempre o
`reloadTime` do jogo. A capsula sai da `janela` (de onde, com que velocidade e quando: na
escopeta e no sniper, so' quando a mao puxa).

### Modelo de fora: o que nao aparece na tela

- **Orientacao errada nao se ve'.** Em perspectiva, arma virada pra frente e pra tras parecem
  igualmente plausiveis. Dos modelos do pacote, so' a pistola vem com o cano no -X (`yaw` de
  -90 graus); as outras quatro vem no +X. O jeito de saber e' medir: a ponta FINA e' o cano.
  `inspecionarModelo.html` faz a conta e imprime a linha de `SPECS`; ela erra em modelo com
  esqueleto, e diz INCONCLUSIVA quando as duas pontas tem a mesma area.
- **Enquadramento errado se disfarca de orientacao errada.** Antes de girar, confira o TAMANHO:
  foram quatro trocas de `yaw` atras de um problema que era de escala.
- **Com esqueleto, vertice cru nao e' onde o vertice aparece.** Quem sabe e'
  `applyBoneTransform`, depois de `skeleton.update()`. `Box3.setFromObject` usa a caixa em
  cache do bind pose: invalide antes (`medirCaixa`). E a pose de repouso do arquivo pode nao
  ser uma pose de uso: o AK guarda um segundo pente solto no ar, que inflava a caixa.
- Trocar o modelo nao troca o icone do HUD: regere em `traceIcons.html`.

### Animacao que vem no arquivo (so' o fuzil)

`WeaponAnimator` toca tres camadas: idle/andar/correr em laco; recarregar, que assume a base e
devolve; e atirar, ADITIVO, porque o ferrolho precisa ciclar com a arma no passo.

- **O clipe de sacar nao e' usado.** Ele traz a arma por tras do ombro, e a manga tapava a tela
  por 0.2 s a cada troca. O fuzil sobe como as outras.
- **A referencia do `makeClipAdditive` e' o proprio clipe, nao o idle.** Sem trilha
  correspondente a subtrair, a posicao segue absoluta e dobra: o ferrolho voava pra o DOBRO
  exato da distancia. Dobro exato e' a assinatura desse erro.
- **A respiracao na mira se atenua pelo PESO** (`acao.weight`, nunca `setEffectiveWeight`, que
  mata o crossfade): so' o `Bone_00` se mexe no idle, e o movimento parte do bind pose.
- O pente que termina encaixado na recarga e' o SOBRESSALENTE, escondido fora dela. Quem
  devolve o original e' o three, quando nenhuma acao reivindica o osso; por isso o `finished`
  desliga a acao no mesmo quadro. Sem isso, um quadro sem pente nenhum.
- **`muzzlePoint` nao acompanha a animacao.** Medir movimento por ele da' zero. Sonde um osso.

### Capsula

O AK cospe o proprio cartucho pela janela, preso ao ferrolho. Com o nosso nascendo junto, eram
dois, por menor que o nosso fosse: a 720 tiros por minuto ha' sempre um do modelo por perto.
Por isso, SO' no fuzil, a nossa capsula so' aparece depois de sair da TELA (`MARGEM`, em NDC,
com um trinco de uma vez so'). As outras cinco armas nascem na janela. **O Z do NDC conta**:
atras da camera a projecao volta espelhada pro meio da tela.

O metodo que resolveu, depois de tres rodadas de teoria: **desligue o suspeito e veja se some.**
E quando o relato de quem joga e a medida discordam, quem esta' errado e' a medida.

## Icones das armas

As silhuetas de `weaponIcons.ts` sao tracadas dos `.glb` por `traceIcons.html`. Desenhadas a mao
elas viravam o mesmo borrao no killfeed. A largura e' comprimento^0.6 (na proporcao real a
pistola some), e o contorno vai ANTES do preenchimento `evenodd`. Elas sao geradas no
aquecimento: sob demanda, o custo caia na primeira troca de arma.

## Efeitos (`src/fx/`)

Cada familia e' uma malha so', com tudo alocado antes: um tiro de escopeta sao nove impactos no
mesmo quadro. `REACOES` (`Effects.ts`) diz o que cada superficie solta: concreto da' po', chapa da'
faisca, madeira lasca.

- **Faisca e tracante sao RISCOS**, do ponto de onde vieram ate' onde estao. Ponto redondo
  voando le' como confete.
- **Fogo e fumaca saem no mesmo desenho**, com a cor ja' multiplicada pela opacidade: quem soma
  luz manda opacidade zero. Fogo que so' soma estoura em branco na terceira camada.
- A poeira recebe a luz do lugar onde nasce e a dos claroes acesos agora.
- Marca perto da quina e' cortada onde a parede acaba, e fica na `Pele`.
- A detonacao da carga se espalha no TEMPO: tudo no mesmo quadro e' um clarao e acabou.
- **Clarao precisa de borda que some.** Plano de cor chapada a 37 cm do olho virava um vidro
  amarelo permanente numa automatica.

**O que cai solto usa `core/pontos.ts`** (pontos com peso ligados por varas, corrigidos por
posicao): o corpo de quem morre, a arma largada, a carga. Tres pontos no plano da face LARGA
bastam pra coisa dura: e' nela que a peca descansa.

## Som (`src/som/`)

Tudo e' feito de conta, em ondas prontas, na carga: a `forja` roda numa linha de execucao so'
dela, e o que for pedido antes da hora e' feito na hora. Na partida so' se toca, entao da' pra
gastar cem filtros num tiro.

- **`CATALOGO` e' a mesa de som.** Cada ficha diz quantas versoes existem, como se faz, o volume
  do pico em dB, quanto o lugar responde e a que distancia o volume vale. Mexer no equilibrio
  do jogo e' mexer ali, e so' ali. A regua: tiro na mao em -3, passo de quem vem em -12 a 3 m.
- A semente vem do nome: o mesmo som em toda carga, entao medida de hoje vale amanha.
- `Mesa` poe no lugar: HRTF pra quem esta' longe o bastante, so' lado pro resto, parede no meio
  abafa (`level.tapado`), galpao ecoa (`level.fechado`). `mundo` cala na pausa e abaixa com o
  clarao; `tela` e' informacao e chega sempre.
- A musica e' partitura, nao faixa: a da compra acaba quando a rodada comeca, a da carga corre
  com o relogio dela.
- **Nao da' pra ouvir daqui: meca.** `init()` aceita um `OfflineAudioContext`. Armadilhas:
  o compressor frio le' ate' 17 dB a menos no instante zero (comece o som em 0.3 s); filtre
  ANTES de emendar o laco, senao a emenda estala; `equalpower` a 90 graus cala um ouvido.
- O que mais fez o tiro parecer tiro foi medir uma gravacao: ela nao decai reto, tem um PATAMAR
  (o lugar respondendo) depois do corpo.

**Gravacoes sao opcionais** (`assets/sounds/`, regras no README de la'). `ShotSamples` acha por
`import.meta.glob`, porque import estatico quebraria a compilacao de quem nao tem o arquivo.
Silencio no comeco do arquivo vira atraso, inteiro. Com menos de tres tomadas, cada copia leva
por baixo um tiro feito aqui, 11 dB mais baixo: a mesma gravacao doze vezes por segundo vira
zumbido. `decodeAudioData` destaca o buffer: os bytes servem uma vez so'.

## HUD e menu

A cara e' a de um estaleiro ao sol, e vale pra peca nova: a vida e' o calado pintado no casco, o
pente mostra bala por bala, as areas usam as bandeiras de sinal A e B, o menu e' uma pilha de
conteineres na frente do proprio mapa ao vivo (`Vitrine`, com o elenco e as armas da partida).

- Uma letra so', Anybody, com eixo de largura: larga nos titulos, estreita nos numeros
  (`--larga`, `--normal`, `--estreita` em `style.css`). `main.ts` espera por ela.
- Amarelo so' na acao principal e no dinheiro. Vermelho so' em perigo. Frase comum, e nao tudo
  em maiuscula.
- Tudo funciona no teclado: setas na pilha de modos, Enter joga, e a folha que fecha devolve o
  foco pra quem a abriu.
- O medidor de vida, a mira e a previa dos ajustes sao o mesmo desenho comandado por variavel de
  CSS: a previa nunca mente.
- Conferido em 1024x768, 1600x900 e 2100x900: mexeu em tamanho, confira nos tres.

## Modos

`GameMode` (`Game.ts`): `comp` (competitivo 5v5, `src/comp/`), `waves` (sobrevivencia),
`firefight` (confronto) e `range` (campo de tiro, `src/modes/ShootingRange.ts`).

### Confronto

Sobrevivencia e' horda que corre pra cima; confronto e' tiroteio contra quem atira de volta.

- **Sem ondas.** `EnemyManager.setSkirmish(n)` so' repoe soldado ate' `n`. Ninguem escala.
- **Voce VOLTA ao morrer**, por `Player.revive()`, e NAO `respawn()`, que e' reinicio de
  partida: apaga melhorias e tranca as armas. Volta no ponto mais LONGE de quem esta' vivo.
- O soldado tem `weight: 0`: e' isso que o mantem fora do sorteio das ondas.
- `respawnIntoFight` precisa devolver `state = 'playing'`, senao o laco de morte reentra a cada
  quadro e o placar do inimigo sobe sozinho.

### Campo de tiro

`Level.useRangeLayout()` esconde os obstaculos e troca os colisores. Alvo que nao e' inimigo
implementa `ShootableTarget` e entra por `combat.setExtraTargets()`: o `CombatSystem` segue
sendo o unico lugar que decide o que a bala acerta.

### Competitivo 5v5

CORSARIOS ataca, GUARDA defende, no ESTALEIRO. `Competitive` manda na partida (fases `freeze`,
`live`, `planted`, `end`; dinheiro, loja, carga, radar, ordens de equipe) e `Bot` cuida de um
corpo so': ver, reagir, mirar, atirar com a MESMA dispersao do jogador, andar.

Regras que custaram uma partida de teste cada:

- **Nenhuma visada de base a base.** Os blocos `H` das linhas 25 e 29 fecham o corredor do meio.
- **Separacao entre aliados DESVIA, nao empurra.** Empurrando pra tras, o bot achava equilibrio a
  27 cm do aliado e ficava ali a rodada inteira. Congelado nao separa.
- **A rodada termina ANTES do dano da explosao**, senao quem morre nela troca o vencedor.
- **A carga nao fica presa com o jogador AFK.** Quem largou com `G` nao repega por 2 s, e os
  bots vao buscar. O lobo solitario nunca e' o portador.
- **Morte e' espectador**, pelos olhos e com a arma do aliado. `revive` seria voltar no meio da
  rodada; `respawn` apagaria a partida. Caiu o ultimo, a camera fica no corpo DELE e depois na
  carga armada (`Game.filmarQueda`), num lugar de onde se ve' os dois (`CameraDaMorte.ve`).
- **Metade da partida era espera** (48% do tempo: quem morre espera 23 s em media, mais 5 de
  intervalo e 9 de compra). Enter comeca a rodada ou vai pra proxima; Espaco, depois de cair,
  corre o resto a `COMP.pressa` vezes. Sao varios passos CURTOS por quadro (`Game.acelerar`): um
  comprido mudaria a fisica e a pontaria dos bots.
- **Quem fecha a loja e' `Competitive.closeBuy`**, nunca so' a tela dela: rodada que acabava com a
  loja aberta deixava o mouse solto na seguinte.
- **A loja solta o mouse** (`pointerFree`), senao sair do pointer lock parecia Esc e pausava.
- **Nascer olhando pro CAMINHO**, nao pro objetivo (`lookAlongPath`).
- Arma de inimigo nao aparece no placar.
- O lado do jogador e' sorteado no comeco: teste de equilibrio tem que alternar os lados.

### Online: o competitivo com amigos

Sala por codigo ou link (`#sala=CODIGO`), ate' dez pessoas, bot em todo lugar vago. So' aparece no
menu com `REDE.servidor` preenchido.

**Quem criou a sala (a "dona") joga a partida de verdade; as outras paginas (as "visitas") mostram.**
As duas rodam o MESMO `Competitive`: na visita ele e' `espelho` e nao decide nada. Por isso regra
nova pede as duas pontas: onde a dona decide, `rede.conta(...)`; em `aconteceu`, a visita faz o mesmo
com o que chegou. So' de um lado, as telas passam a contar historias diferentes.

- **Cada um manda no proprio corpo, e em mais nada.** Andar esperando resposta de longe seria
  horrivel. O resto (compra, tiro, granada, pegar, largar) ele pede, e a dona confere em `pediu`.
  Armar e desarmar nao tem pedido: a dona ve' a tecla na pose dele.
- **Ninguem ve' ninguem onde esta' agora.** A tela fica 50 a 90 ms no passado (`RelogioDaTela`), sempre
  entre duas fotos, senao o corpo anda aos trancos. Tiro, queda e explosao esperam a mesma hora; o
  que e' so' com voce (dano, dinheiro) vale na chegada (`NA_HORA`).
- **O tiro vale pelo que quem atirou viu.** Ele diz quem acertou e que horas a tela dele mostrava; a
  dona volta os corpos ate' aquela hora (`ondeEstava`, no maximo 0.7 s) e confere distancia, parede,
  cadencia e municao.
- **A partida nao para.** Esc abre o menu por cima (`Game.porCima`, com o `Input` surdo), aba escondida
  segue no `Compasso`, e nao ha' camera lenta nem rodada acelerada. Enter pula a espera quando todos
  apertam.
- **Quem cai vira bot na hora; quem volta senta na rodada seguinte** (`antesDaRodada`). Queda de ate'
  `REDE.graca` segundos nem conta: a conversa continua de onde parou.
- **O que chega veio de outra maquina.** Campo novo entra na tabela de `conversa.ts`, que confere um por
  um. Nome e recado de gente vao em `textContent`, nunca em `innerHTML`.
- **Mudou o que vai no fio? Suba `REDE.versao`**: quem ficou com a pagina velha aberta recebe um aviso em
  vez de uma partida quebrada.
- Pela reserva, cada mensagem que CHEGA no servidor conta na cota gratis: por isso a foto vai uma vez
  so' e ele copia (`mandarVarias`).

Medido com duas e tres paginas nesta maquina: corpos parados a 2 cm um do outro; com 200 ms de ping,
40 de tremor e 5% de perda, 96% dos quadros no passo certo e 12 de 12 tiros certeiros aceitos.

### A tatica dos bots

- **O plano e' do time.** `plano.ts` guarda rotas, postos (`HOLDS`) e lances. O ataque espera
  escondido, joga fumaca, sai quando ela esta' no ar, e o clarao vem 1.2 s depois. Quem corre
  junto com a granada chega antes dela.
- **Esconderijo se calcula.** Os pontos de espera escritos a mao ficavam na mira de dois a cinco
  postos: o time morria no descampado e nao sobrava gente pra entrar. `Terreno.espera` procura
  celula perto da entrada, fora da vista de todo posto, por caminho pouco exposto.
- **Da maioria dos esconderijos nao sai granada**: o muro que esconde tambem tapa. Os lances
  saem de celulas conferidas com a fisica (`ROTAS[..].lances`).
- **O bot joga de mentira antes** (`arremesso.ts`): umas quarenta tentativas com a MESMA conta de
  voo da granada, espalhadas pelos quadros do gesto. E a pontaria nem era o problema: as
  explosivas iam pra morto e pra area vazia, a 25-56 m de qualquer um. ONDE e QUANDO decidem.
- **Clarao da' pra desviar** (`BotSkill.desvia`), e o do aliado e' avisado no radio.
- **Rajada curta em qualquer distancia**, e entre uma e outra `esquiva` e' a chance de andar de
  lado. Ele freia (`FREADA`) antes de a arma poder atirar: atirando andando, nenhum tiro acerta.
  Pistola e submetralhadora andam sempre.
- **Levar tiro atrapalha a mira dele tambem** (`onHurt`), e o colete segura parte. Pente vazio com
  o inimigo perto e' hora da pistola.
- **Ouvir manda.** Tiro 50 m, passo 17, armar e desarmar 24 (`BOTS.hear*`). Sem isso um
  defensor desarmou do lado de um atacante parado, e foi o que originou esta parte toda.

### Pra onde o bot olha

Bot burro na tela raramente e' mira ruim: e' bot olhando pra parede, empilhado, ou parado onde
nao ve' nada. As regras que ficaram:

- **Posto fixo tem que ENXERGAR o que segura.** Quatro dos dez `HOLDS` originais nao enxergavam.
- **Olhar pra onde o perigo APARECE** (`pontoDeAparicao`): a quina por onde ele vai sair, e nao o
  ponto dele atras do muro. A visada e' na altura da cabeca (1.55 m).
- **E um palmo PRA FORA da quina** (`abrirDaParede`), e nao na aresta: raspando, metade da visao
  e' parede. Se o corpo escorrega, confere de novo.
- **Agachar atras de engradado cega** (olho a 1.16 m, borda a 1.25): so' agacha onde ainda ve'.
- **No pos-plant, o guarda olha pra onde cabem mais entradas** junto da carga (`olharDoPosto`), e
  ouvir o desarme e' o que o vira pra ela.
- Agachado so' parado: correndo agachado ninguem notava no corpo de caixas, e com pernas sim.

Medido em 83 rodadas so' de bots (nivel normal), 10 amostras por segundo:

- parado de cara pra parede: 2.7% do tempo antes do palmo pra fora, 0.4% depois;
- levou tiro de lado ou de costas: 71 de 72 viraram em 1 s;
- parado colado num aliado (menos de 1.5 m): 1.3% do tempo;
- o ataque ganha 52% das rodadas (+-6, em 306) e planta em pouco mais da metade;
- duelo de fuzil a 10 m, do instante em que ele te ve' ate' te matar: 1.5 s no facil, 1.0 no
  normal, 0.7 no dificil. A 20 m: 2.0, 1.4 e 1.0.

### O corpo

`BotBodies` veste os bots e os inimigos com os personagens do Quaternius (CC0). O corpo e' uma
PELE: quem manda em posicao, mira e caixa de acerto continua sendo o `Bot`. Tudo ou nada: faltando
um arquivo, todos voltam pro corpo de caixas.

- **A bala acerta o corpo DESENHADO** (`silhueta.ts`): uma capsula por osso, lida so' quando um tiro
  passa perto. Eram duas caixas em volta dos pes: correndo de lado ou agachado, ate' nove decimos
  do rosto que se via ficavam fora delas. Hoje sobra fora 1 a 5% da cabeca de frente e ate' 17% de
  lado (cabelo). Bala contra parede segue sendo caixa.
- **Cada personagem chega em quatro pecas e sai uma malha.** Cada vertice vai pra posicao de
  repouso JA' deformada, porque as pecas usam bind poses diferentes.
- O three limpa o nome do osso (`UpperArm.L` vira `UpperArmL`), e o modelo olha pra +Z.
- **Locomocao e' mistura de seis clipes** com fase casada pela pisada e `timeScale` tirado da
  velocidade NATURAL de cada um. Sem casar fase, pe' cruza pe'; sem casar velocidade, patina.
- **Segurar arma, agachar, arremessar e cair nao vem no pack**: saem de conta. IK de dois ossos
  leva as maos a arma (`Figura`), e o arremesso e' uma tabela de maos (`LANCE`).
- **A granada sai da mao em `GRENADES.solta` (0.16 s)**, e o gesto tem que concordar com ela.
- O corpo que voce assiste some (`povHidden`). O do jogador, em vida, e' so' sombra.
- Os inimigos das ondas saem de uma RESERVA pronta: clonar esqueleto custa mais que um quadro.

**Queda** (`Boneco.ts`): dezessete pontos com peso, e os ossos seguem. Licoes: limite de junta
tratado como correcao comum INJETA energia (o corpo da' cambalhota): mova a posicao anterior
junto. E limite que nunca solta faz o corpo rastejar: so' vale enquanto ele cai.

**A morte do jogador:** a camera sai da cabeca, recua e mostra quem atirou (`CameraDaMorte`). A
camera lenta (`Ritmo`, `LENTA`) segura o tempo do JOGO, nunca a mao de quem joga.

## Movimento do jogador

Modelo Quake/Source em `Player.updateMovement`: atrito SEMPRE no chao, e a aceleracao so' empurra
ate' a velocidade alvo na direcao da tecla. Os numeros (`PLAYER.accelGround`, `frictionGround`...)
sao FRACAO da velocidade alvo por segundo, por isso arma pesada muda a velocidade sem mudar a
resposta. Contra-strafe para em 50 ms, contra ~200 ms soltando: a diferenca e' a tecnica. No ar
so' se acrescenta ate' `airWishSpeed`: freia e curva, nao arranca.

- Queda em meio passo: o pulo da' 0.99 m em qualquer taxa de quadros (ia de 0.88 a 0.98).
- Agachado o corpo tem 1.3 m, como os bots. Com 1.05 o olho ficava atras ate' do bloco mais baixo.
- Mouse capturado, Ctrl+tecla e' do jogo (agachar e' Ctrl). Ctrl+W, so' em tela cheia
  (`TECLAS_PRESAS`); fora dela, o `beforeunload` pergunta.
- `WEAPON_DEFS.moveMult` pesa a arma; o bot usa a mesma conta.

## Mouse e campo de visao

- **Sensibilidade na unidade que os taticos dividem** (`CAMERA.grauPorPonto`, 0.022 grau por ponto):
  quem joga digita o numero que ja' usa. A conta antiga valia 5.73 vezes esta.
- **O campo de visao e' o DEITADO em 16:9**; `fovEmPe` converte pro vertical do three (106 sao 73.5).
- Mirando, o mesmo gesto anda o mesmo tanto na TELA em qualquer arma, vezes a "sensibilidade ao mirar".
- O mouse e' pedido CRU, sem a aceleracao do sistema. Quem nao sabe recusa, e ai' vale o comum. O
  evento `pointerlockerror` chega DEPOIS do `catch`, com o segundo pedido ja' feito: por isso o prazo.
- Roda de alta resolucao pica um clique em varios eventos: `Input.onWheel` junta antes de trocar de arma.

## O tiro

O que a mira promete, a bala cumpre. Parado e mirando na cabeca, o primeiro tiro de pistola, fuzil,
Desert Eagle e luneta acerta sempre, de 10 a 45 m. Antes, a 45 m, o fuzil acertava 55% e a luneta 4%.

- **A bala sai com a dispersao de ANTES dela.** O `bloom` cresce depois do tiro; somando antes, cada
  tiro carregava o proprio coice.
- **A cadencia e' a da ficha em qualquer fps**: o atraso do quadro e' descontado do tiro seguinte.
  Sem isso o fuzil de 720 por minuto dava de 640 a 707.
- **Clique um tico adiantado fica guardado** (`GATILHO.guarda`) e sai na hora; troca de arma o apaga.
  Sem ele, clicando no ritmo da mao, a pistola engolia de 20 a 50% dos tiros.
- Pente vazio recarrega sozinho, e arma guardada segue descansando (`Weapon.descansar`).

## Recuo

O padrao e' DETERMINISTICO (`Weapon.recoilStep()`), com so' um tico de aleatorio: da' pra decorar.
Ele e' um OFFSET somado a mira, nunca uma alteracao do `pitch`/`yaw`: volta sozinho, e quem
compensou termina com a mira mais baixa.

**`recoilPitch` e' a subida de UM tiro, e nao soma inteira.** O alvo decai por `recoilRecovery`
inclusive atirando, entao segurar o gatilho leva a um patamar. Medido (`recoil.html`, carregador
cheio, em graus):

| arma      | sobe | abre | razao V/H |
|-----------|------|------|-----------|
| pistola   | 2.2  | 3.3  | 0.66      |
| deagle    | 3.2  | 2.9  | 1.10      |
| smg       | 4.0  | 6.0  | 0.67      |
| fuzil     | 5.5  | 8.3  | 0.67      |
| escopeta  | 2.0  | 0.3  | 6.0       |
| sniper    | 3.3  | 0.3  | 11        |

A razao e' o que faz o padrao ser aprendivel: nas automaticas ela mora perto de 0.65. Mexa em
`recoilPitch` e `recoilYaw` juntos; `recoilRecovery` mexe nos dois de uma vez. Meca na pagina, e
nao jogando: por software o fuzil dispara 1.5 tiro por segundo.

## Balanco, arrasto e tremor

So' aparencia; a fisica fica em `PLAYER`. A arma e' DURA de proposito, em tres cortes pela metade,
um por pedido de quem joga: nao afrouxe sem pedir. `BOB_*`, `SWAY_*` e `KICK_*` no `ViewModel`;
`CAMERA` e `FX.screenShakeDecay` no `config.ts`. Amplitude e rigidez sao alavancas diferentes:
baixando so' a amplitude, o movimento fica menor e igualmente molenga.

## Dois builds

- **`npm run build`** — `dist/` com os assets separados. E' o que o Pages publica, e nao ha' limite
  de tamanho: modelo pesado e' so' mais um arquivo.
- **`npm run build:single`** — `dist/rpk-fps.html` com TUDO em base64, pra jogar offline. Nao e' o
  deploy. **Ele FALHA em vez de sair quebrado**: asset que virasse referencia solta sumiria calado.

`assetsInlineLimit` responde diferente por modo. `gltf.ts` abre modelo com **meshopt** (o
decodificador vai embutido, e' o preferido), Draco e KTX2 (wasm por URL: so' no site). **Nao chame
`setDecoderPath` nem `setTranscoderPath`**: o three aponta pros decodificadores com
`import.meta.url`, e o Vite ja' resolve isso sozinho.

**A ordem do `main.ts` nao e' arbitraria:** o renderer nasce primeiro (so' ele sabe que textura
comprimida a GPU aceita), depois modelos, corpos e letra, e o `Game` recebe tudo pronto, pra o
aquecimento cobrir os materiais.

## Armadilhas

- **NUNCA mude a quantidade de luzes da cena em jogo.** Entrar ou sair uma luz (ate' `visible =
  false`, ou esconder o pai dela) recompila TODOS os materiais e trava o quadro por centenas de
  milissegundos. Luz nasce na inicializacao e apaga com `intensity = 0`. Pelo mesmo motivo,
  material que vai desaparecer nasce `transparent: true`.
- **O aquecimento renderiza um quadro de verdade** com tudo a vista: `renderer.compile` nao cobre
  sombra nem upload. Os figurantes seguem vivos, porque descartar o ultimo material de um
  programa descarta o programa. Confira com `renderer.info`: hoje sao **42 programas do
  aquecimento ao fim de todos os modos**; se subir em jogo, tem trabalho no quadro errado. E
  confira nas TRES qualidades: por software so' roda a baixa, e isso ja' escondeu um programa.
- Vetor temporario de modulo e' reescrito por quem voce chama. Vai usar depois do callback? Clone.
- Em GLSL: `smoothstep(a, b)` com `a > b` e' indefinido, e `fwidth` zero pede `max(.., 1e-5)`.
- `PCFSoftShadowMap` nao existe mais no r185: cai em `PCFShadowMap` e enche o console.
- Pointer lock nao funciona em navegador headless.
- **Tecla que aperta botao do menu chega tambem no jogo**: os dois ouvem a janela, e o menu primeiro.
  Enter pra jogar pulava a fase de compra. Quem trata a tecla para a propagacao dela, e entrar em
  `playing` limpa o `Input`.

## Como testar

`window.__RPK` e' a instancia do `Game`. Nao espere o relogio: por software o jogo roda a ~2 fps e o
`dt` tem teto, entao segundos reais viram decimos de jogo. Avance o tempo na mao:

```js
g.loop = () => {};              // o laco do navegador roda junto e atrapalha a medida
g.input.locked = true;          // sem pointer lock no headless
g.audio.init = () => {};        // som mudo
for (let t = 0; t < segundos; t += 1 / 60) g.update(1 / 60);
```

- **Fps nao se mede aqui.** Vale medir `renderer.info` (desenhos, programas, geometrias, texturas)
  e o tempo do `update`, este com a maquina livre.
- Pra simular muitas rodadas, desligue desenho, HUD, efeitos e `figura.animar`: nada disso decide
  tiro, visao ou rota, e uma rodada inteira cai pra ~1 s.
- **Monte o cenario e repita.** Duas partidas iguais variam mais que muita mudanca. Duelo pede 60 ou
  mais; equilibrio de rodada, 200 ou mais (+-7 pontos).
- **Tecla:** ponha direto no `Set` do `Input`, no mesmo `evaluate` que avanca o tempo.
- Mudou a camera sem desenhar? `matrixWorld` esta' velha: chame `updateMatrixWorld()`.
- Camera em z EXATAMENTE 0 com giro zero mostra o chao branco: e' o rasterizador por software, e
  nao o jogo. Use z = 0.2.
- Inimigo morto por `takeDamage` no teste nao conta: chame `g.onEnemyKilled(e)` tambem.
- Metrica que confirma a hipotese nao vale nada se a hipotese escolheu o que medir.

**O online** se testa com varias paginas do mesmo Chromium e o servidor local (`servidor/README.md`), e
em tempo REAL: so' troque o `render` por nada, e deixe o laco correr.

- Chromium headless precisa de `--disable-features=WebRtcHideLocalIpsWithMdns,LocalNetworkAccessChecks,`
  `LocalNetworkAccessChecksWebSockets,LocalNetworkAccessChecksWebRTC`, senao so' a reserva funciona.
- Pra encurtar a compra, `import('/src/config.ts')` na pagina devolve o mesmo `COMP` do jogo. Pra acelerar
  tudo, multiplique `performance.now` e o `requestAnimationFrame` nas duas paginas.
- `evaluate` do Playwright conta como gesto da pessoa: pra ver o convite "Entrar em campo", force
  `navigator.userActivation`.
- Lugar de teste sai da grade de andar, e nao de um raio: de DENTRO de um bloco tudo parece livre, e a
  granada e' cuspida pro outro lado.
- Atraso e perda: embrulhe o `send` de `RTCDataChannel` e `WebSocket` num `setTimeout`.
