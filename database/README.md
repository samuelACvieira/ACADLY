# PostgreSQL

O banco local `acadly` usa migrations versionadas em `migrations/`. Execute `npm run db:migrate` na raiz; a conexão administrativa vem de `.env.admin` (ignorado pelo Git). A aplicação conecta com o usuário restrito configurado em `.env`.

As migrations 001/002 contêm as sete tabelas aprovadas, hash de senha e sessões. A migration 003 adiciona atributos de atividades, metas por usuário e índice de sessão ativa. O runner registra versões em `schema_migrations`, aplica cada arquivo em transação e pode ser executado novamente com segurança.

Nunca salve credenciais reais neste diretório nem no controle de versão.
