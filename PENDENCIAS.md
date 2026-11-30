# Pendências

Itens conhecidos que ficaram para depois, do mais para o menos importante.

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
- Nome e ícone: o app se chama "Treinos" e o ícone é um halter, mas metade dele hoje é saúde.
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
- "Ver execução" abre uma busca de vídeo (ou o link que você salvar); não há biblioteca própria de vídeos.

## Menores

- Conflito entre aparelhos é resolvido por "último envio vence", registro a registro.
- Peso corporal só em kg, mesmo com a unidade de carga em libras.
- A entrega real das notificações e a função dentro do Supabase não têm teste automatizado.
