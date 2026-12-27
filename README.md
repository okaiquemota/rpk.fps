# RPK.FPS

FPS de arena que roda no navegador. Sem engine de jogo, sem instalação, sem
conta: abre a página e joga. Feito em **TypeScript + Three.js + Vite**, tudo
escrito à mão.

[![Publicar no GitHub Pages](https://github.com/okaiquemota/rpk.fps/actions/workflows/pages.yml/badge.svg)](https://github.com/okaiquemota/rpk.fps/actions/workflows/pages.yml)

### ▶ [Jogar agora](https://okaiquemota.github.io/rpk.fps/)

[![Uma dobradinha no estaleiro: o navio atracado ao fundo, fumaça no pátio A, o fuzil disparando e um aliado atirando ao lado](docs/screenshot.jpg)](https://okaiquemota.github.io/rpk.fps/)

Quatro modos: um **competitivo tático 5 contra 5** com rodadas, economia, loja e
carga pra armar ou desarmar; aguentar ondas de inimigos; trocar tiro com
soldados que atiram de volta; ou treinar no campo de tiro. Seis armas de fogo,
faca e três granadas, com padrão de recuo determinístico: dá pra decorar o
desenho de cada arma e compensar puxando o mouse ao contrário.

Quase tudo é gerado por código. As texturas são calculadas na placa de vídeo ao
abrir, os 82 sons são sintetizados amostra por amostra, e navio, galpão,
contêiner, mão e granada são geometria escrita à mão. De arquivo há seis armas,
onze personagens, uma letra e duas gravações, e todos são **opcionais**: faltando
um deles, o jogo usa a versão feita por código e segue funcionando.

## Rodando

```bash
npm install
npm run dev      # http://localhost:5173
```

| Comando | O que faz |
|---|---|
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` | typecheck + bundle de produção em `dist/` |
| `npm run build:single` | `dist/rpk-fps.html` — o jogo inteiro num arquivo só |
| `npm run preview` | serve o `dist/` (útil pra testar o build) |
| `npm run typecheck` | só o `tsc`, sem gerar nada |
| `npm run assets` | quanto pesa cada asset, nos dois formatos de build |

**São duas saídas diferentes, e a diferença importa.** `build` gera a pasta
`dist/` com os assets como arquivos separados — é isso que o GitHub Pages
publica. `build:single` embute tudo em base64 num HTML só (uns 10 MB), pra baixar
e jogar offline com duplo clique; é um extra, não o deploy.

## Controles

| Tecla | Ação |
|---|---|
| `W` `A` `S` `D` | Mover |
| `Shift` | Correr (só pra frente) · no competitivo: andar em silêncio |
| `Espaço` | Pular · no competitivo, depois de cair: acelera o resto da rodada |
| `Ctrl` / `C` | Agachar |
| Botão esquerdo | Atirar · faca: golpe rápido · granada: lançar longe |
| Botão direito | Mirar · faca: golpe forte · granada: lançar curto, por baixo |
| `R` | Recarregar (com o pente vazio ela recarrega sozinha) |
| `1` a `4` / scroll | No competitivo: principal, pistola, faca e granadas |
| `1` a `7` / scroll | Nos outros modos: uma tecla por arma |
| `Q` | Voltar pra arma anterior |
| Setas | Olhar (alternativa ao mouse) |
| `Enter` | No competitivo: começa a rodada, ou vai pra próxima, sem esperar |
| `B` | Loja (competitivo, no começo da rodada) |
| `E` | Armar / desarmar a carga, pegar arma do chão (competitivo) |
| `G` | Largar a carga ou a arma na mão (competitivo) · trocar de granada (campo de tiro) |
| `Tab` | Placar (competitivo) |
| `L` | Limpar a parede de padrão (campo de tiro) |
| `F` | Tela cheia |
| `F3` | Painel de diagnóstico (fps, desenhos, renderizador) |
| `Esc` | Pausar |

O menu inteiro também funciona no teclado: setas escolhem o modo, `Enter` joga.

### Ajustes

- **Jogo:** sensibilidade na mesma conta dos outros jogos de tiro tático (dá pra digitar o
  seu número), sensibilidade ao mirar, botão direito que segura ou alterna, mouse sem a
  aceleração do sistema e campo de visão.
- **Mira:** cor, tamanho, espessura, vão, ponto e se ela abre quando o tiro vai sair
  torto, com prévia ao lado.
- **Imagem:** qualidade (baixa, média, alta), resolução, e uma chave que segura os
  60 quadros baixando a resolução sozinha quando o jogo pesa.
- **Som:** volume, música, e som pra fone de ouvido, que diz se o passo veio de
  frente, das costas ou de cima.

### Sobre a captura do mouse

Um FPS precisa capturar o cursor (pointer lock) para a mira funcionar direito.
O jogo pede isso ao começar, junto com tela cheia, e **continua tentando a cada
clique** — o navegador recusa a captura em situações passageiras (logo depois de
você sair de um lock com Esc, por exemplo), e desistir na primeira recusa
condenava a partida inteira.

Enquanto a captura não vem, entra o modo de mira solta: o mouse continua girando
a câmera, e empurrá-lo contra a borda da tela mantém o giro, para você dar a
volta completa sem o cursor esbarrar na moldura. Esse giro só age com o mouse em
movimento — largar o cursor na borda não faz a tela girar sozinha — e pode ser
desligado nos ajustes.

**Uma página dentro de um iframe pode ter a captura bloqueada por política do
navegador, e aí não há o que o jogo faça.** Nesse caso, rode-o fora do iframe:
`npm run dev`, ou `npm run build:single` e abra o `dist/rpk-fps.html` direto no
navegador. Tela cheia (`F`) também ajuda bastante, porque a área para girar o
mouse passa a ser o monitor inteiro.

## Modos

- **Competitivo 5v5** — duas equipes de cinco, você e nove bots, no mapa
  **ESTALEIRO**: um cais de verdade, com um navio atracado de um lado, armazém de
  tijolo, galpão de zinco, guindaste e fileiras de contêineres. São duas áreas de
  armar (A e B), meio, escritório e cais. Os **CORSÁRIOS** atacam e precisam armar
  a carga numa das áreas; a **GUARDA** defende e precisa impedir ou desarmar.
  Explicado em detalhe logo abaixo.
- **Sobrevivência** — ondas de inimigos, melhorias entre elas. Você morreu, acabou.
- **Confronto** — tiroteio contra soldados armados, cinco em campo o tempo
  todo. Não há ondas nem escalada de vida: a dificuldade é que eles atiram de
  volta. **Morrer não encerra a partida** — você volta no ponto mais longe de
  quem está vivo. Quem termina é o placar (25 abates) ou o relógio (5 min), e
  todas as armas já entram liberadas.
- **Campo de tiro** — sem inimigos, tudo liberado, granadas inclusive, e munição infinita.
  Serve pra sentir recuo e som, e pra comparar armas com número em vez de
  impressão: uma parede clara registra os impactos e o painel mostra o
  **agrupamento** (raio médio dos furos em torno do centro deles). `L` limpa a
  parede pra repetir o teste. Há marcos no chão a 10, 20 e 30 m, e cinco alvos
  que caem e levantam — três parados a distâncias diferentes e dois em
  movimento, pra treinar acompanhamento.

Tudo que você faz rende experiência. São nove patentes, de Grumete a Almirante, e o
perfil guarda partidas, vitórias, abates e precisão de cabeça — no seu navegador, sem
conta.

## Jogar com amigos

No menu do Competitivo, **Jogar com amigos** cria uma sala. Passe o código ou o link: cabem até
dez pessoas, cada uma escolhe o lado, e onde faltar gente entra bot.

- Quem criou a sala é quem roda a partida, no próprio navegador. Se fechar a página, a
  sala acaba.
- Quem chega no meio entra na rodada seguinte, no lugar de um bot. Quem cai é trocado por
  um bot na hora, e volta do mesmo jeito.
- A partida não pausa: `Esc` abre o menu com ela rolando. `Enter` pula a espera quando
  todo mundo aperta, e não há rodada acelerada.
- Os computadores se ligam direto uns nos outros, pra ter menos atraso. Quem está na sala
  consegue ver o endereço de internet dos outros, então chame só quem você conhece.

Isso depende do servidor que apresenta um jogador ao outro. Ele fica em
[`servidor/`](servidor/README.md), com as instruções pra rodar e publicar. Sem ele, o
botão não aparece, e o resto do jogo é o mesmo.

## O competitivo

Rodadas curtas, morte de verdade e dinheiro contado. Ganha quem fizer **7
rodadas**; depois da sexta, os lados trocam.

- **Rodada.** 9 s congelado pra comprar (`Enter` começa antes), 1:55 de rodada. O ataque vence
  eliminando a defesa ou fazendo a carga explodir (40 s depois de armada); a
  defesa vence eliminando o ataque antes de armarem, desarmando, ou deixando o
  relógio zerar.
- **Morreu?** A câmera sai da sua cabeça, mostra quem atirou e o quanto de vida
  sobrou nele, e depois você assiste o resto pelos olhos de um aliado, com a arma
  que ele tem na mão (clique troca de quem). `Espaço` acelera o resto da rodada
  quatro vezes, e `Enter` pula o intervalo. Se o time inteiro cair com a carga
  armada, a câmera vai pra ela.
- **Carga.** Um atacante nasce com ela. Armar leva 3.2 s parado dentro da
  área; desarmar, 10 s (5 s com kit). Largou ou morreu com ela, qualquer
  atacante pode pegar. O radar marca as áreas, e a carga quando cai ou é armada.
  Nos dez segundos finais a música sobe junto com o bipe.
- **Economia.** Começa com $800. Vitória paga $3.250–3.500; derrota paga
  $1.400 e sobe $500 a cada derrota seguida, até $3.400. Abate paga conforme a
  arma — mais pela submetralhadora e pela escopeta, quase nada pela sniper, e
  $1.500 pela faca. Armar e desarmar dão bônus.
- **Loja (`B`).** Pistolas, armas de curta distância, fuzis, colete, colete com
  capacete, kit de desarme (só a defesa) e granadas. Abre no congelamento e nos
  primeiros 20 s, perto da sua base. A arma comprada fica com você enquanto
  estiver vivo.
- **Granadas.** Explosiva (dano em área, atravessa pouco colete), flash (cega
  quem estiver olhando — virar de costas salva) e fumaça, que fecha a visão dos
  bots e a sua: dentro da nuvem os vultos somem a menos de dois metros, dos dois
  lados. Botão esquerdo lança longe, direito lança curto; correr e lançar vai
  mais longe.
- **Onde o tiro pega.** No corpo que você vê, na pose em que ele está, e não numa
  caixa em volta dele. Cabeça ×4, peito ×1, barriga ×1.25, pernas ×0.75.
  Colete corta parte do dano no tronco; o capacete protege a cabeça. Cada arma
  fura colete numa medida própria.
- **Precisão tática.** Diferente dos outros modos, aqui o movimento custa
  precisão: parado e mirando, o primeiro tiro vai exatamente onde a mira está;
  segurando o gatilho ela abre, andando abre mais, correndo e pulando quase não
  acerta. Agachado fecha. `Shift` vira andar em silêncio — os bots ouvem passos.
- **Faca.** Golpe rápido ou forte; pelas costas, o forte mata.
- **Movimento.** Aceleração e atrito no estilo dos táticos clássicos: o atrito
  age sempre no chão, então apertar a tecla oposta (contra-strafe) para em
  ~50 ms, contra ~200 ms soltando a tecla. No ar dá pra frear e curvar, não
  pra ganhar velocidade em linha reta. `Ctrl` agacha e continua andando para
  os lados; em tela cheia o jogo segura `Ctrl+W` pra ele não fechar a aba.

### Os bots

Três níveis (fácil, normal, difícil), que mudam o tempo de reação, o erro de mira, o
controle do recuo, quanto eles andam de lado no meio do tiroteio e a chance de virar o
rosto pro clarão. O resto é igual pra todos:

- **Jogam em time.** O ataque espera escondido, joga a fumaça, entra quando ela já
  está no ar e solta o clarão por cima. A defesa segura ângulos conferidos: de cada
  posto dá pra ver o que ele guarda.
- **Miram a granada antes de jogar.** Cada lance é simulado com a mesma física da
  sua, então ela cai onde devia, inclusive batendo na parede.
- **Ouvem.** Tiro, passo e, principalmente, a carga sendo armada ou desarmada. Quem
  está guardando a carga vira pra ela na hora.
- **Compram com o dinheiro que têm**, dividem o time entre as rotas, buscam a carga
  caída, rotacionam quando ela é armada e avisam no rádio.
- **Atiram com as mesmas regras que você:** a mesma dispersão, o mesmo recuo e o
  mesmo dano por região do corpo. Dão rajadas curtas, andam de lado entre uma e outra,
  perdem a mira quando levam tiro e puxam a pistola se o pente acaba com você perto.

## Como a sobrevivência funciona

- **Ondas.** Cada onda traz mais inimigos, com mais vida e mais rápidos. Tipos
  novos entram conforme as ondas avançam: capanga (onda 1), corredor (2),
  atirador (3), brutamontes (5, e em toda onda múltipla de 5).
- **Temperos de onda.** Cerca de uma onda em cada três vem com um modificador:
  *horda* (muitos corredores fracos), *elite* (poucos, duros, valem mais) ou
  *cerco* (atiradores por toda parte). Aparece no HUD ao lado do número da onda.
- **Melhorias.** Toda onda limpa abre uma escolha entre três cartas, de um baralho
  de onze — dano, cadência, recarga, carregador, dispersão, velocidade, vida,
  roubo de vida, colete por onda, dano em headshot e munição por abate. Elas
  acumulam (cada uma com um teto próprio) e valem pela partida inteira; a tela
  final mostra o que você montou.
- **Armas.** Seis, e cada uma aparece como item na arena numa onda:
  pistola (desde o início), fuzil (2), submetralhadora (3), escopeta (4),
  Desert Eagle (6) e sniper (8). A sniper tem luneta de verdade — mirar troca a
  tela pela mira telescópica, e sem mirar ela é quase inútil, de propósito.
  Quem manda na hora de aparecer é o campo `unlockWave` de cada arma.
- **Vida.** Regenera até 50 depois de 6 segundos sem tomar dano. Passar de 50
  exige kit de vida — que os inimigos dropam e que aparece entre as ondas.
- **Pontos.** Cada abate vale os pontos do tipo, e a sequência multiplica: o `x` do
  HUD sobe a cada morte seguida (até 10) e zera se você passar 4 segundos sem matar
  ninguém. Headshot vale 50 extras; limpar a onda N vale N × 100.
- O recorde fica salvo no `localStorage`.

## Arquitetura

```
src/
  config.ts             os números de balanceamento e de imagem num lugar só
  main.ts               renderer, modelos, letra e Game, nessa ordem
  core/                 o que liga tudo
    Game.ts             laço principal, modos, aquecimento
    Pos.ts              o quadro: HDR, brilho, oclusão, névoa, cor
    Fluidez.ts          baixa e devolve a resolução pra segurar os 60 quadros
    Vitrine.ts          o cenário vivo atrás do menu
    Audio.ts            o vocabulário do som: "um tiro ali", "um passo aqui"
    pontos.ts           a física do que cai solto: corpos, armas, carga
    Input.ts  Ritmo.ts  gltf.ts  gpu.ts  math.ts  formas.ts  ShotSamples.ts
  world/                o cenário
    TacticalMap.ts      o ESTALEIRO, desenhado como grade de texto
    Estaleiro.ts        quem é dono de cada parede, e a roupa dela
    fachadas.ts  pecas.ts  sinais.ts    portas, contêineres, placas, marcações
    Level.ts            céu, sol, colisão e a troca de arranjo entre os modos
    forno.ts  receitas.ts               as texturas, calculadas na carga
    luz.ts              luz indireta calculada uma vez e guardada no cenário
    Arena.ts  Campo.ts  Obra.ts  Materiais.ts  Pele.ts  ceu.ts
    NavGrid.ts  Physics.ts  Pickups.ts  miudezas.ts
  player/               movimento, melhorias, corpo e câmera da morte
  weapons/
    WeaponDefs.ts  Weapon.ts  Combat.ts     as regras
    ViewModel.ts                            a arma na tela
    WeaponModels.ts  vestidas.ts  acabamento.ts   do arquivo à arma pronta
    empunhaduras.ts  gestos.ts  mao.ts  bracos.ts  onde a mão pega e o que ela faz
    armasDeFora.ts  pegadas.ts              a mesma arma na mão dos outros
  enemies/              tipos, IA, ondas e projéteis
  comp/
    Competitive.ts      rodadas, economia, loja, carga, ordens de equipe
    Bot.ts              um bot: ver, ouvir, mirar, atirar, andar
    plano.ts            rotas, postos e esconderijos
    arremesso.ts        o ensaio da granada antes de jogar
    Grenades.ts         voo, explosão, cegueira e fumaça
    BotBodies.ts  Figura.ts  Boneco.ts      o corpo: vestir, animar, cair
    silhueta.ts         onde a bala pega nele, osso por osso
  fx/                   impactos, fogo, fumaça, cápsulas, marcas, detonação
  som/                  a fábrica de sons, a mesa, a música e o ambiente
  modes/ShootingRange.ts
  ui/                   HUD, placar, loja, menu, ajustes, radar, ícones
```

Cada arquivo abre com um comentário que explica o papel dele e o que já deu errado ali.

## Decisões que valem explicar

**O jogo**

- **O cenário colide como AABB.** Sem engine de física. `moveCharacter` resolve um
  eixo por vez, o que dá deslizamento em parede e subida de degrau de graça. Gente é
  a exceção: a bala testa uma cápsula por osso, no lugar em que o corpo está desenhado.
- **A arma atira na cadência da ficha em qualquer taxa de quadros.** O tiro quase nunca
  cai no instante de um quadro, então o atraso é descontado do seguinte.
- **O mapa do competitivo é uma grade de texto.** Cada caractere é uma célula
  de 2 m (`#` muro, `H` pilha de contêineres, `c` engradado, `A`/`B` áreas…), e
  dela saem os colisores e a navegação dos bots. O navio, o armazém e o guindaste
  são roupa por cima: nada passa de 14 cm da linha da parede, então o que se vê é
  o que segura a bala.
- **O tiro sai do olho, não do cano.** O raycast parte do centro da tela; o
  tracer é que sai da boca da arma. É o que todo FPS faz, e é o que faz a mira
  parecer honesta.
- **O padrão de recuo é determinístico**, não aleatório: dá para decorar o
  desenho de cada arma e compensar puxando o mouse ao contrário. E o recuo é um
  offset somado à mira, nunca uma alteração do `pitch`/`yaw` do jogador — por
  isso ele volta sozinho quando a rajada acaba.
- **As melhorias são multiplicadores num só objeto** (`Stats`), que as armas e o
  jogador consultam. Uma melhoria nova não toca no balanceamento, e o
  balanceamento não precisa saber que melhorias existem.

**A imagem**

- **O quadro inteiro é desenhado com luz de verdade** (HDR) e só vira imagem de
  tela no último passe. É isso que deixa o sol, o clarão e a faísca vazarem luz em
  volta, e a qualidade trocar no meio da partida sem travar.
- **Só o sol é luz ao vivo.** O céu, o que rebate das paredes e as luminárias são
  calculados uma vez, na carga, com raios de verdade: o chão ao lado do casco
  vermelho é avermelhado, e a arma escurece quando você entra no galpão.
- **As texturas saem de um forno.** Uma receita descreve forma, cor, aspereza e
  metal no mesmo lugar, e a placa de vídeo calcula os mapas ao abrir o jogo. A tinta
  é separada do que há por baixo, então uma chapa só veste o galpão azul e o
  contêiner vermelho, com a ferrugem da cor certa nos dois.
- **A arma é renderizada numa cena separada**, com câmera e FOV próprios. Sem
  isso ela atravessa parede.
- **Dentro da fumaça a névoa está no mundo**, e não num véu por cima da tela: o que
  está perto se vê, o que está longe some, e a vida e a munição continuam legíveis.
- **A quantidade de luzes da cena nunca muda depois que o jogo carrega**, e os
  shaders são todos compilados na tela inicial. Os dois detalhes existem pelo
  mesmo motivo: no three, qualquer um deles fora de hora trava o quadro.
- **Pools pré-alocados em tudo que é efeito.** Um tiro de escopeta gera 9
  impactos no mesmo quadro; alocar nesse momento é engasgo na hora errada.
- **Os ícones das armas no HUD são traçados dos próprios `.glb`**, não
  desenhados no olho — o que vai no bundle são coordenadas, então o ícone
  continua existindo sem os modelos.

**O som**

- **Os sons são fabricados na carga**, numa linha de execução separada, em várias
  versões cada. Na partida só se toca, então dá pra gastar cem filtros num tiro.
- **O lugar conta.** O que é do mundo chega do lado certo, abafado se houver parede
  no meio e com eco dentro do galpão. O que é seu vai direto.
- **O tiro foi afinado contra uma gravação**, medindo as duas curvas: o que faltava
  no sintetizado era o patamar que o lugar devolve depois do estalo.

Durante o jogo, `window.__RPK` expõe a instância do `Game` — dá pra bisbilhotar
`__RPK.player`, `__RPK.enemies.enemies`, etc. no console do navegador.

## Publicando

O repositório já traz um workflow de GitHub Pages
(`.github/workflows/pages.yml`), e o jogo está no ar em
[okaiquemota.github.io/rpk.fps](https://okaiquemota.github.io/rpk.fps/).

Para ligar num fork:

1. **Settings → Pages → Source: "GitHub Actions"**
   Não escolha *"Deploy from a branch"*: nesse modo o GitHub serve os arquivos
   do repositório como estão, e o `index.html` da raiz é o arquivo fonte — ele
   aponta para `/src/main.ts`, que o navegador não sabe executar. O resultado é
   uma página crua, sem estilo e sem jogo. (Se isso acontecer, a própria página
   avisa e diz o que corrigir.)
2. Faça push na branch de publicação (ou rode o workflow à mão pela aba
   **Actions**)
3. O jogo sai em `https://<usuario>.github.io/rpk.fps/`

Servido assim, a página fica no topo do navegador — sem iframe no caminho — e a
captura do mouse funciona normalmente. É a diferença entre jogar com mira de FPS
de verdade e jogar no modo de mira solta.

## Desempenho

Se o fps estiver ruim, **a primeira coisa a checar é o `F3`**. Ele mostra o nome do
renderizador e acende em vermelho quando o navegador caiu pra renderização por
software (SwiftShader, llvmpipe, WARP). Nesse estado cada pixel sai da CPU, e ligar
a aceleração por hardware no navegador resolve o que nenhuma otimização
resolveria. Detectado o caso, o jogo já nasce adaptado: qualidade baixa e
resolução em 50%.

Fora isso, o custo é **por pixel**, não por objeto: o cenário inteiro sai em menos de
cem desenhos por quadro. A alavanca mais forte é a resolução, porque o custo cresce
com a área, e a chave "Segurar os 60 quadros" mexe nela sozinha. Depois dela vem a
qualidade: a baixa desliga oclusão e brilho e encurta a sombra.

## Créditos

**Fuzil: "Ak47", por wburton** — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
via [Sketchfab](https://sketchfab.com/3d-models/ak47-831519a097d84e079fd8bc4b15e5b57d).
Alterado para o espaço do viewmodel (escala, orientação, enquadramento, acabamento).
Esta licença **exige** atribuição — o crédito também aparece na tela inicial do
jogo.

**Outras cinco armas: Ultimate Guns Pack, por Quaternius**, via
[Poly Pizza](https://poly.pizza) — CC0.

**Personagens: Ultimate Modular Men e Women Packs, por Quaternius**
([quaternius.com](https://quaternius.com/packs/ultimatemodularcharacters.html)) — CC0.

**Letra: Anybody, por Etcetera Type Co** — SIL Open Font License 1.1.

Detalhes e o resto em [`CREDITS.md`](CREDITS.md). Bibliotecas: three.js, Vite e
TypeScript.

## Ideias pro próximo fim de semana

Coisas que o código já está preparado pra receber:

- [ ] Mais mapas competitivos (o `TacticalMap` é uma grade de texto — um
  mapa novo é outra grade, e outra roupa por cima)
- [ ] Mais armas (o roteiro está no `CLAUDE.md`, em "Arma nova")
- [ ] Inimigo que voa ou que explode ao morrer
- [ ] Melhorias raras/lendárias, e melhorias que mudam como a arma funciona
- [ ] Chefe a cada dez ondas
- [ ] Jogar com amigos pela rede, e placar online
- [ ] Suporte a gamepad
