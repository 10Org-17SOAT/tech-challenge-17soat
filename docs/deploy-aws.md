# Deploy da aplicação na AWS

A infraestrutura fica em dois outros repositórios, cada um com state próprio
no mesmo bucket S3 e com pipeline própria:

| Repositório | O que cria | Chave do state |
|---|---|---|
| [`tech-challenge-infra-k8s`](https://github.com/10Org-17SOAT/tech-challenge-infra-k8s) | Rede (VPC, subnet, security group) e a VM com K3s | `tech-challenge-soat/terraform.tfstate` |
| [`tech-challenge-infra-db`](https://github.com/10Org-17SOAT/tech-challenge-infra-db) | RDS PostgreSQL | `tech-challenge-soat/database.tfstate` |

Este repositório não roda Terraform. Ele lê os outputs dos dois states direto
do S3, com [`cluster-output.sh`](../.github/scripts/cluster-output.sh) e
[`db-output.sh`](../.github/scripts/db-output.sh), e implanta a aplicação no
cluster.

Ordem: `tech-challenge-infra-k8s` → `tech-challenge-infra-db` → deploy da
aplicação.

## Deploy pela pipeline (#129)

Todo commit em `main` que passa no CI vira imagem (`cd.yml`) e é implantado
pelo `deploy.yml`, em dois jobs no environment `production`. Se a migração
falhar, o rollout não acontece:

```
cd.yml (imagem) ──► db-migrate ──► deploy
```

| Job | O que faz |
|---|---|
| `db-migrate` | Lê os states (action `tf-outputs`: IP da VM e `api_url` do state do cluster, `db.env` do state do banco), busca o kubeconfig por SSH (action `kubeconfig`, com retry de ~10 min enquanto o K3s sobe), aplica o ConfigMap `rds-ca` e o Secret `app-secrets`, roda o Job `db-migrate` (`k8s/overlays/aws-migrate`) com a imagem do commit e espera ele completar. Se falhar, mostra os logs e o deploy para, com a versão anterior no ar. |
| `deploy` | Rollout da API (`k8s/overlays/aws`) com a imagem do commit e espera o `rollout status`. |

O state remoto é a única fonte dos endereços: nada é copiado à mão para
variáveis do GitHub. O Secret `app-secrets` é reaplicado em todo deploy, com
`DB_USER`/`DB_PASSWORD` lidos do state do banco dentro do próprio step (nunca como
output de job). Migrations precisam ser compatíveis com a versão anterior do
código ([ADR-0006](./adr/0006-migrations-compativeis-com-a-versao-anterior.md)).

Uma mudança na infraestrutura não dispara este deploy. Se ela trocar o IP da VM
ou recriar o banco, rode o deploy de novo à mão.

## Secrets e variables do environment `production`

| Tipo | Nome | Origem |
|---|---|---|
| Secret | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Usuário IAM do CI, criado pelo bootstrap do `tech-challenge-infra-k8s` (`docs/terraform.md`, seção 14, de lá) |
| Secret | `SSH_PRIVATE_KEY` | Metade privada da chave em `ssh_public_key` do `production.tfvars` do `tech-challenge-infra-k8s`, dedicada ao ambiente |
| Secret | `JWT_SECRET` | Fixo, gerado uma vez (`openssl rand -base64 48`). Trocar desloga todo mundo. |
| Secret | `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | Primeiro admin (senha com 12+ caracteres) |
| Secret | `BREVO_API_KEY` | Chave de API do Brevo (envio dos e-mails ao cliente) |
| Variable | `MAIL_FROM` | Remetente verificado no Brevo. Fora do repositório, que é público |
| Variable | `TF_STATE_BUCKET`, `AWS_REGION` | `terraform -chdir=bootstrap output`, no `tech-challenge-infra-k8s` |

O `deploy.yml` também pode ser disparado à mão (Actions → *CD - Deploy K8s*, a
partir de `main`) para reimplantar ou voltar para uma imagem que já está no
registry.

## Subir o ambiente à mão

Exceção consciente, por exemplo para depurar sem a pipeline. Use as mesmas
etapas, na mesma ordem, a partir da raiz deste repositório (precisa de AWS CLI,
`jq` e `kubectl`):

```bash
# 1. Infraestrutura: aplique antes, cada uma no seu repositório, o
#    tech-challenge-infra-k8s e depois o tech-challenge-infra-db
#    (terraform init -backend-config=backend.hcl && terraform apply -var-file=production.tfvars).

# TF_STATE_BUCKET = bucket do state; os scripts leem os outputs dele.
export TF_STATE_BUCKET=<bucket>

# db.env com os dados do banco (não versionado).
printf 'DB_HOST=%s\nDB_PORT=%s\nDB_NAME=%s\n' \
  "$(.github/scripts/db-output.sh db_host)" \
  "$(.github/scripts/db-output.sh db_port)" \
  "$(.github/scripts/db-output.sh db_name)" \
  > k8s/components/aws-runtime/db.env

# 2. Kubeconfig (a VM instala o K3s no primeiro boot; pode levar alguns minutos).
eval "$(.github/scripts/cluster-output.sh kubeconfig_command)"
export KUBECONFIG=$PWD/kubeconfig

# 3. CA da AWS: o RDS só aceita TLS e a CA dele não está no trust store do Node.
curl -fsSLo global-bundle.pem \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
kubectl create configmap rds-ca --from-file=global-bundle.pem \
  --dry-run=client -o yaml | kubectl apply -f -

# 4. Secret com as credenciais reais. Nunca em arquivo versionado. Use o mesmo
#    JWT_SECRET do environment, ou os tokens emitidos pela pipeline deixam de valer.
kubectl create secret generic app-secrets \
  --from-literal=DB_USER="$(.github/scripts/db-output.sh db_username)" \
  --from-literal=DB_PASSWORD="$(.github/scripts/db-output.sh db_password)" \
  --from-literal=JWT_SECRET='<mesmo valor do secret JWT_SECRET>' \
  --from-literal=BOOTSTRAP_ADMIN_EMAIL='<email do admin>' \
  --from-literal=BOOTSTRAP_ADMIN_PASSWORD='<senha do admin, 12+ caracteres>' \
  --from-literal=BREVO_API_KEY='<mesmo valor do secret BREVO_API_KEY>' \
  --dry-run=client -o yaml | kubectl apply -f -

# 5. app.env: link de aprovação no e-mail e remetente do Brevo (não versionado).
printf 'APP_BASE_URL=%s\nMAIL_FROM=%s\n' \
  "$(.github/scripts/cluster-output.sh api_url)" '<mesmo valor da variable MAIL_FROM>' \
  > k8s/components/aws-runtime/app.env

# 6. Migration e aplicação, com a imagem do commit.
IMAGE=<DOCKERHUB_IMAGE>:<sha>
.github/scripts/render-overlay.sh k8s/overlays/aws-migrate "$IMAGE" migrate.yaml
kubectl delete job db-migrate --ignore-not-found && kubectl apply -f migrate.yaml
kubectl wait --for=condition=complete job/db-migrate --timeout=5m
.github/scripts/render-overlay.sh k8s/overlays/aws "$IMAGE" manifests.yaml
kubectl apply -f manifests.yaml && kubectl rollout status deployment/api
```

Os dois overlays usam o component `k8s/components/aws-runtime`, que liga
`DB_SSL=true`, monta a CA em `NODE_EXTRA_CA_CERTS`, usa `NODE_ENV=production` e
**não** roda o seed: os usuários do seed têm senha versionada no repositório. O
primeiro admin vem de `BOOTSTRAP_ADMIN_*`.

## Destruir

Na ordem inversa da criação: primeiro o banco, no `tech-challenge-infra-db`,
depois a rede e a VM, no `tech-challenge-infra-k8s`. Os passos estão nos
READMEs de cada um.
