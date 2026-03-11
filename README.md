# Pulse Market

MVP de marketplace com fluxo completo de compra e venda, construido com Node.js + Express + SQLite.

## O que o projeto entrega

- autenticacao com sessao (`buyer` e `seller`)
- catalogo com busca, filtro e ordenacao
- carrinho com atualizacao de quantidade e remocao
- checkout transacional (baixa de estoque + criacao do pedido)
- painel do vendedor para publicar produto e atualizar status de pedido
- interface web unica para ambos os perfis

## Stack

- Node.js
- Express
- SQLite (`data/marketplace.db`)
- express-session

## Estrutura

```text
.
|-- server.js                # API + regras de negocio + seed inicial
|-- public/
|   |-- index.html           # layout da aplicacao
|   |-- styles.css           # tema visual
|   |-- script.js            # logica frontend
|   `-- images/              # assets locais (hero e placeholders)
|-- data/
|   `-- marketplace.db       # banco sqlite
`-- README.md
```

## Requisitos

- Node.js 18+ (recomendado 20+)

## Como rodar

```bash
npm install
npm start
```

Aplicacao:

- app: `http://localhost:3000`
- health: `http://localhost:3000/health`

Modo desenvolvimento (watch):

```bash
npm run dev
```

## Contas demo

Criadas automaticamente no primeiro start (seed):

- comprador: `buyer@pulse.local` / `123456`
- vendedor: `seller@pulse.local` / `123456`

## Variaveis de ambiente

| Variavel | Obrigatoria | Default | Descricao |
|---|---|---|---|
| `PORT` | nao | `3000` | Porta HTTP |
| `SESSION_SECRET` | nao | `troque-este-segredo-em-producao` | Segredo da sessao |

Exemplo:

```bash
SESSION_SECRET=minha-chave-forte PORT=4000 npm start
```

## Fluxo rapido para testar

1. Entrar com `seller@pulse.local`.
2. Publicar um produto no painel do vendedor.
3. Sair.
4. Entrar com `buyer@pulse.local`.
5. Adicionar item ao carrinho e finalizar pedido.
6. Sair.
7. Entrar novamente como vendedor e atualizar status do pedido.

## API (resumo)

### Auth

| Metodo | Rota | Descricao |
|---|---|---|
| `GET` | `/api/auth/session` | Sessao atual |
| `POST` | `/api/auth/register` | Criar conta |
| `POST` | `/api/auth/login` | Login |
| `POST` | `/api/auth/logout` | Logout |

### Produtos

| Metodo | Rota | Descricao |
|---|---|---|
| `GET` | `/api/products` | Lista catalogo |
| `GET` | `/api/products/:id` | Produto unico |
| `POST` | `/api/products` | Criar produto (seller) |
| `PATCH` | `/api/products/:id` | Atualizar produto (seller dono) |

### Carrinho (buyer)

| Metodo | Rota | Descricao |
|---|---|---|
| `GET` | `/api/cart` | Ler carrinho |
| `POST` | `/api/cart/items` | Adicionar item |
| `PATCH` | `/api/cart/items/:id` | Atualizar quantidade |
| `DELETE` | `/api/cart/items/:id` | Remover item |
| `POST` | `/api/cart/checkout` | Finalizar pedido |

### Pedidos

| Metodo | Rota | Descricao |
|---|---|---|
| `GET` | `/api/orders/my` | Pedidos do comprador |
| `GET` | `/api/seller/orders` | Pedidos do vendedor |
| `PATCH` | `/api/seller/orders/:id/status` | Atualizar status (seller) |

## Exemplos de requisicao (curl)

Login:

```bash
curl -i -c cookie.txt -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"buyer@pulse.local\",\"password\":\"123456\"}"
```

Ler catalogo:

```bash
curl http://localhost:3000/api/products
```

Adicionar item no carrinho (autenticado):

```bash
curl -b cookie.txt -X POST http://localhost:3000/api/cart/items \
  -H "Content-Type: application/json" \
  -d "{\"productId\":1,\"quantity\":1}"
```

Checkout (autenticado):

```bash
curl -b cookie.txt -X POST http://localhost:3000/api/cart/checkout
```

## Resetar banco local

Para voltar ao estado inicial (seed), pare o servidor e remova:

```text
data/marketplace.db
```

Ao subir novamente, o seed recria usuarios e produtos demo.

## Notas

- o projeto usa sessao em memoria (adequado para MVP/local)
- para producao, migrar para store de sessao externa (ex: Redis) e banco gerenciado
