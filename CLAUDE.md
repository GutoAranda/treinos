# Instruções para o Claude neste repositório

## Ao corrigir um bug

Toda correção tem duas partes, sempre:

1. **Corrigir o caso relatado** e entender a causa (não só o sintoma).
2. **Procurar a mesma causa no resto do app** antes de dar por terminado:
   - nomeie o padrão da causa (ex.: "folha aberta dentro de uma área que rola", "dado apagado automaticamente", "consulta limitada aos últimos N dias", "filtro que só olha hoje");
   - busque esse padrão no código (`grep` pelos mesmos componentes, rotas, classes e condições);
   - corrija os outros lugares em que ele se repete, ou explique por que ali não é problema;
   - quando der, acrescente um teste que trave a regra.
3. **No relato ao usuário**, liste à parte: o bug corrigido e os casos semelhantes encontrados (corrigidos ou descartados, com o motivo).

## Regras do projeto

- Respostas em português do Brasil.
- Mudança visual: renderizar (capturas do app real) e pedir aprovação antes de publicar.
- Toda mudança de interface ou design vale para os três tamanhos e os dois temas: conferir sempre em celular (390 px), tablet (820 px) e PC (1280 px), no claro e no escuro, com antes e depois. Não dar por pronto o que foi visto só no celular.
- Publicar em `main` só com a aprovação explícita do usuário; o trabalho fica num branch até lá.
- Rodar `npm test` antes de cada commit.
- Nada de dados de saúde pessoais do usuário em código, commits ou no site público.
