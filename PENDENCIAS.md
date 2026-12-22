# Pendências

Itens conhecidos que ficaram para depois, do mais para o menos importante.

## Pauta atual (reunião de 03/12/2026)

Em ordem. O que está marcado como feito saiu das listas abaixo.

1. **Arrumação** (feito): este arquivo revisado; botões de adicionar com o ícone da marca; folha "Nova tarefa" e proporção dos cartões revistas.
2. **Uso real**: uma semana de uso no iPhone, anotando o que incomoda (teclado, gestos, tema escuro, leitor de tela).
3. **Hábitos**: rever a função de acompanhar hábitos (registro do dia, metas, sequência, tela de gestão). Levantar o que incomoda antes de desenhar.
4. **Notificações em um toque**: avisos de check-in da manhã e de checkout da noite feitos no app e na função (falta republicar a função `notify` no Supabase com `supabase/functions/notify.bundle.ts`). Ainda falta: chave pública fixa no app e tela só com "Ativar neste aparelho".
5. **Rotina, segunda fase**: atalhos na tela inicial (item 39).
6. **Treino**: a janela de substituir ganhou busca direta por exercício ou equipamento (feito). O cadastro de equipamentos da academia (item 16) foi descartado: ninguém preencheria. Ao adicionar exercício no treino em curso, a janela oferece no topo o que ficou para trás em outros treinos da semana (feito). O Histórico ganhou o "Relatório de treino": texto com plano, adesão (treinos, séries e cargas), evolução e sessões, para copiar ou enviar a quem orienta (feito). A rotina aceita carga planejada por exercício (referência da adesão; sem ela, vale a sessão anterior) e a adesão virou indicador na aba Treino e no card Corpo (feito). A adesão passou a guardar as versões do plano: cada dia é medido pelo plano que valia nele, a referência de carga recomeça quando a prescrição do exercício muda, repetições viraram a quarta parte da nota e semana de deload não entra nas cargas (feito). Ao importar uma rotina por link, o app pergunta se ela entra no lugar de uma rotina atual: a antiga vai para a reserva ou é apagada, e os dias dela na agenda passam para a nova ou ficam vazios; a aba Treino ganhou a seção "Reserva" e o link passou a levar a carga planejada (feito). O treino concluído ganhou o cartão "Rendimento": veredito contra a sessão anterior, plano cumprido (séries, repetições, cargas), volume contra a última vez da rotina e cada exercício com a melhor série de antes e de agora (feito). A aba Treino ganhou "Compartilhar todas num link": um link só leva todas as rotinas em uso e a agenda; quem abre vê todas e escolhe entre trocar o plano inteiro, trocar só as de mesmo nome ou só adicionar (feito). Drop sets no treino: botão "Drop" acrescenta o drop à última série feita com a carga já reduzida (cerca de 20%), sem descanso antes dele; a fileira fica recuada e fora da numeração, a referência do treino passado casa por tipo de série, e drops não contam como carga ou repetições abaixo do plano na adesão e no rendimento (feito). Superset no treino: a cada série marcada o app abre o próximo exercício do grupo, o descanso só começa ao fechar a rodada e o cartão mostra com quem alterna e a rodada atual (feito).

Fora deste ciclo: abrir o app para outras pessoas (ver "Abrir para outros usuários"). Dados de saúde de terceiros são dados sensíveis pela LGPD e exigem o encarregado de privacidade e orientação jurídica antes de qualquer convite.

## Notificações: configuração precisa ficar simples

O envio funciona, mas a configuração atual foi pensada para um único usuário que também é o dono do projeto
no Supabase. Antes de abrir o app para outras pessoas:

- **Chave pública de envio no nível do app, não do usuário.** Hoje cada usuário vê o botão "Gerar chaves" e a
  chave pública fica na linha dele em `notification_settings`. Só existe um par de chaves no servidor, então um
  segundo usuário geraria uma chave que não funciona. A chave pública deve ir para `web/.env` (ou uma tabela de
  configuração pública) e o botão de gerar chaves deve sair da tela.
- **Para o usuário final, um toque.** A tela de Notificações deve ter só "Ativar neste aparelho" e as preferências.
  Toda a parte de segredos, função e agendamento é tarefa de quem instala, feita uma vez.
- **Botão "Enviar notificação de teste"**, para confirmar na hora que funcionou, sem cadastrar medicação de teste.
- **Indicador de saúde do envio** em Ajustes (último envio, última falha), em vez de consultar o banco.
- **Instalação do servidor em um passo**: script com a CLI do Supabase que cria segredos, publica a função e agenda.

## Abrir para outros usuários

- **Cadastro e recuperação de senha no app.** Hoje a conta é criada no painel do Supabase e não há "esqueci a senha".
- **Dados de saúde de terceiros são dados sensíveis (LGPD).** Exige base legal, termo de consentimento, política de
  privacidade e forma de exportar e excluir a conta. Precisa de orientação jurídica antes de qualquer convite.
- **Excluir conta** apagando tudo no servidor (hoje só o backup/exportação existe).
- **Conteúdo padrão neutro.** Rever textos e campos do diário para servirem a qualquer pessoa, com seções opcionais.
- **Custos e limites do plano gratuito do Supabase** com mais gente (linhas, execuções da função por minuto).
- **Nome, domínio e ícone definitivos**, e repositório/hospedagem que não dependam de uma conta pessoal.

## Interface

- Reordenar exercícios arrastando (hoje é por setas, na rotina, e por menu, no treino).
- "Esqueci a senha" depende de a URL do site estar autorizada no Supabase (Authentication > URL Configuration).
- Revisão em aparelho real: teclado cobrindo campos, gestos, leitor de tela. O tema escuro e o tablet foram vistos só em parte.

## Limites conhecidos dos recursos novos

- Biblioteca de exercícios: nomes e instruções foram traduzidos automaticamente, sem revisão de um profissional de
  educação física. As fotos são de banco de imagens, com qualidade irregular, e três fichas não têm foto.
- A base traz "ombros" como um músculo só: não há separação entre deltoide anterior, lateral e posterior.
- O mapa do corpo é esquemático (formas simples), não uma ilustração anatômica.
- As fotos são baixadas na primeira vez que cada ficha é aberta; sem internet, só aparecem as já vistas.

- Importação de sono: lê a exportação do Apple Saúde e CSV. Não há leitura direta de relógio nem de Android (Health Connect), porque um app de navegador não tem acesso a essas fontes.
- Aviso de fim de descanso em segundo plano depende de o navegador manter o cronômetro rodando: costuma funcionar no Android e raramente no iPhone.
- "Ver execução" abre uma busca no TikTok (ou o link que você salvar); não há biblioteca própria de vídeos.

## Menores

- Conflito entre aparelhos é resolvido por "último envio vence", registro a registro.
- Peso corporal só em kg, mesmo com a unidade de carga em libras.
- A entrega real das notificações e a função dentro do Supabase não têm teste automatizado.

## Recursos possíveis, ainda não escolhidos

Lista levantada em 01/12/2026. Os números são os da lista original; os que faltam aqui foram escolhidos para implementação.

**Treino**

**Saúde**
- 21. Ciclo menstrual.
- 23. Sintomas e efeitos colaterais como registro próprio, ligado à medicação.
- 25. Água, cafeína e alimentação.
- 26. Compartilhar o relatório por link com validade, em vez de PDF.

**Uso por outras pessoas**
- 31. Cadastro pelo próprio usuário (hoje a conta é criada à mão no Supabase).
- 32. Termo de consentimento e política de privacidade (LGPD; envolver o encarregado de privacidade).
- 33. Excluir conta e exportar tudo pelo próprio usuário.
- 34. Conteúdo neutro: registro de humor genérico ou configurável.

**App e infraestrutura**
- 38. Publicação nas lojas (App Store e Google Play).
- 39. Widget e atalhos na tela inicial do celular.
- 40. Apple Watch ou Wear OS para marcar séries.
- 41. Login por biometria ou PIN.
- 42. Histórico de alterações com desfazer e resolução de conflito entre aparelhos.
- 43. Teste em aparelho real e com leitor de tela.
- 44. Revisão das traduções da biblioteca de exercícios.

## Sobras do pacote de 25 recursos (01/12/2026)

- **Notificações (1)**: a tela ganhou teste no aparelho e indicador do último envio do servidor, mas a instalação do servidor continua manual (segredos, função e agendamento no Supabase). Para ativar com um toque para qualquer pessoa, colocar a chave pública em `web/.env` como `VITE_VAPID_PUBLIC_KEY`. Faltam avisos novos na função: check-in da manhã e lembrete de medidas e fotos.
- **VeryFit (19 e 20)**: a importação é pelo export do Apple Saúde (a pulseira sincroniza com ele). Não há leitura automática: um site não acessa o Apple Saúde nem o app da pulseira. Automático exige app nativo.
- **Perfil de treinador (36)**: só o compartilhamento de rotina por link foi feito. Treinador vendo dados de alunos exige contas ligadas, consentimento explícito do aluno, regras de acesso no banco e revisão de LGPD com o encarregado de privacidade.
- **Fotos de progresso (14)**: ficam só no aparelho. Sincronizar exige armazenamento de arquivos no Supabase e decisão sobre guardar imagens sensíveis no servidor.
- **Séries arrastáveis (6)**: exercícios se reordenam arrastando; séries, pelo menu da série (o arrasto lateral da fileira já é o gesto de repetir).

## Marca Aranda

Feito: nome, símbolo, ícones, fontes, tela de abertura e ícone de adicionar nos botões.

- Frases da abertura e do fechamento do dia: ficam "Check-in feito. Bom dia." e "Dia registrado. Boa noite." até nova decisão.
- Divulgação (loja de apps, site, posts): padronagem de equipamentos para o treino, Athos para a rotina, Burle Marx para a mente, fotos em cor natural e textos no tom de voz definido.
- Testar a importação do Apple Saúde (VeryFit) com um arquivo real e ajustar se algo não entrar.
