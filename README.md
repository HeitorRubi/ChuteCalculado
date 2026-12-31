# ChuteCalculado

App gratuito para organizar os estudos por ciclo, no computador e no celular. Serve para concurso, vestibular e estudo
pessoal, como aprender programação.

> **Em desenvolvimento.** Ainda não há versão para instalar. O que está descrito aqui é o que o app vai fazer.

## A ideia

Quem estuda muitas matérias precisa decidir todo dia o que estudar e por quanto tempo. Um calendário fixo quebra no
primeiro imprevisto, e a pessoa passa a se sentir atrasada.

O ChuteCalculado troca o calendário por um **ciclo**. Cada matéria recebe uma quantidade de horas, e a pessoa estuda na
ordem e no dia que puder. Não há prazo nem meta diária, e dia sem estudo não gera cobrança.

## Como funciona o ciclo

1. O app divide cerca de 60 horas entre as matérias. Recebe mais tempo a que vale mais pontos, é mais difícil para a
   pessoa ou tem mais conteúdo.
2. Cada hora é um **quadradinho**, que enche conforme o cronômetro anda. O que ficou pela metade continua na próxima vez.
3. Matéria com todos os quadradinhos cheios espera as outras.
4. Quando todas enchem, o ciclo recomeça.

## O que o app vai fazer

- **Montar o ciclo** a partir do edital ou de um objetivo de estudo. A pessoa sempre confere antes de usar.
- **Acompanhar os assuntos**, mostrando quanto falta em cada matéria.
- **Registrar questões** e guardar as erradas e os chutes em cadernos, para treinar depois.
- **Fazer simulados** com relógio, gabarito e correção.
- **Mostrar o desempenho:** onde dá para ganhar mais pontos e o que mais caiu nas provas anteriores.
- **Gerar resumos de revisão** com base nos erros da pessoa e nos livros dela, citando a página.
- **Juntar celular e computador** pelo Wi-Fi de casa.

## Inteligência artificial, só se quiser

O ciclo, as questões, os cadernos e os simulados funcionam sem IA. Quem quiser usar tem dois caminhos:

- **No app:** no computador, ele usa a IA que a pessoa já tem instalada (Claude, GPT, Antigravity ou uma local). O app nunca
  pede nem guarda login ou senha.
- **Por fora:** o app entrega um pedido pronto para copiar em qualquer IA e lê a resposta colada de volta.

Nada vai para a IA sem a pessoa pedir ou ligar essa opção.

## Seus dados são seus

- Tudo fica nos aparelhos da pessoa. Não há conta para criar, servidor do projeto nem coleta de uso.
- Livros e provas ficam no computador. Pelo app, só saem os trechos enviados à IA que a pessoa escolheu.
- O app faz backup sozinho e não apaga nada sem confirmação.

## Tecnologia

Tauri 2 (Rust), React e TypeScript, com um código só para computador e celular.

## Participar

Ideias e avisos de erro são bem-vindos nas [issues](https://github.com/HeitorRubi/ChuteCalculado/issues). Código de outras
pessoas fica para quando o app estiver firme.

## Licença

O código usa a licença [AGPL-3.0](LICENSE): qualquer um pode usar e mudar, desde que mantenha o código aberto.

As imagens de `assets/` e `src-tauri/icons/` ficam fora dela. A letra dos títulos (Dela Gothic One) usa a licença OFL, e os
ícones do menu (Tabler Icons), a MIT.
