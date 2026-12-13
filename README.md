# ACADLY

Plataforma web de organização acadêmica com React, Node.js/Express e PostgreSQL.

## Executar localmente

Pré-requisitos: Node.js 22.12 ou superior, npm e PostgreSQL local na porta `5432`, com o banco `acadly`.

```sh
npm install
npm run db:migrate
npm run dev:backend
npm run dev:frontend
```

Rode backend e frontend em terminais separados. O app fica em `http://localhost:5173`; a API atende em `http://localhost:3000/api/v1`. O endpoint de disponibilidade é `GET /health` sob o prefixo da API.

O ambiente local usa `.env` para a conexão da aplicação e `.env.admin` para migrations. Ambos são ignorados pelo Git. A senha nunca deve ser copiada para este README. A configuração local atual usa `acadly_app`, uma conta PostgreSQL sem privilégios administrativos. Para configurar essa conta em outra instalação, forneça credenciais administrativas localmente no `.env` ignorado e execute uma vez `npm run db:secure-role`; o script gera a senha da aplicação no próprio computador e separa as credenciais administrativas em `.env.admin`. Não publique esses arquivos.

## O que está implementado

- Landing page responsiva, cadastro, login, logout e sessão persistente.
- Senhas com Argon2id, sessões opacas armazenadas como hashes, proteção CSRF, limitação de login e troca de senha.
- Perfil, preferências de notificações e alteração de credenciais.
- Cadastro e CRUD isolado por usuário de disciplinas, atividades, planos, sessões e notificações. Atividades têm tipo (tarefa, prova ou trabalho), prioridade, prazo e conclusão.
- Calendário acadêmico em visões mensal e semanal, conectado a prazos e sessões planejadas/realizadas.
- Cronômetro de estudo com início/fim persistidos, associação opcional à disciplina e retomada da sessão ativa após recarregar.
- Metas de estudo diárias, semanais e mensais, com progresso calculado pelas sessões encerradas.
- Relatórios por dia e disciplina, horas estudadas, atividades concluídas/pendentes e histórico agregado.
- Sugestões determinísticas baseadas em prazos atrasados, prioridades, metas e distribuição de tempo. Não é usado um serviço de IA.

## API privada

Prefixo: `/api/v1`. Todas as rotas abaixo, exceto saúde e autenticação pública, exigem sessão autenticada. Requisições mutáveis exigem `X-CSRF-Token`.

- Autenticação: `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `PATCH /auth/me`, `PATCH /auth/password`, `POST /auth/logout`.
- CRUD: `/disciplines`, `/activities`, `/study-plans`, `/study-sessions`, `/notifications`.
- Produto: `GET /dashboard`, `GET /calendar?from=YYYY-MM-DD&to=YYYY-MM-DD`, `GET /reports?period=week|month`, `GET /insights`.
- Metas: `GET /goals`, `PUT /goals/daily|weekly|monthly`, `DELETE /goals/daily|weekly|monthly`.
- Preferências: `GET`, `PUT` e `DELETE /notification-settings`.

O backend inclui o `user_id` autenticado em todas as consultas de dados pessoais. As chaves estrangeiras compostas impedem vínculos a registros de outra conta.

## Migrations e testes

`npm run db:migrate` executa migrations versionadas dentro de transações. A migration 003 adiciona tipo/prioridade de atividade, metas por usuário/período e índice que permite uma sessão ativa por usuário; não remove nem recria as sete tabelas originais.

```sh
npm run test:db
npm run test:backend
npm run build:frontend
```

Os testes cobrem autenticação, troca de senha, CSRF, limite de login, isolamento CRUD, calendário, metas, relatórios, recomendações e unicidade da sessão ativa. Usuários de teste são temporários e removidos ao final.

## Limites e configuração de produção

O produto local não envia e-mails; recuperação de senha e mensagens externas precisam de um provedor SMTP/API e configuração de segredos. As notificações atualmente são registros internos do app, sem entrega push/email automática. As sugestões são regras transparentes sobre os próprios dados, não IA. O rate limiter de autenticação está em memória; múltiplas instâncias exigem armazenamento compartilhado. Antes de publicar, configure HTTPS/domínio, `FRONTEND_ORIGIN`, política de cookies, backup/restore, observabilidade e uma política operacional para migrations. Contas preexistentes criadas antes da autenticação têm `password_hash` vazio e precisam cadastrar uma senha por um fluxo administrativo seguro antes de poderem entrar.
