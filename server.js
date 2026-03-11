const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const session = require("express-session");
const sqlite3 = require("sqlite3");
const { open } = require("sqlite");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET =
  process.env.SESSION_SECRET || "troque-este-segredo-em-producao";

const DATA_DIR = path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "marketplace.db");
const AUTH_ROLES = ["buyer", "seller"];
const ORDER_STATUS = ["placed", "paid", "shipped", "delivered", "cancelled"];

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function normalizeText(value, maxLength = 120) {
  return String(value ?? "")
    .trim()
    .slice(0, maxLength);
}

function normalizeEmail(value) {
  return normalizeText(value, 160).toLowerCase();
}

function emailIsValid(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function nowIso() {
  return new Date().toISOString();
}

function toInteger(value) {
  const parsed = Number.parseInt(String(value), 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function toCents(value) {
  const numeric = Number(String(value).replace(",", "."));
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  return Math.round(numeric * 100);
}

function fromCents(value) {
  return Number(value) / 100;
}

function passwordHash(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function passwordMatches(password, storedHash) {
  const [salt, key] = String(storedHash || "").split(":");
  if (!salt || !key) {
    return false;
  }
  const computed = crypto.scryptSync(password, salt, 64).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(key));
}

function safeUserRow(row) {
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role
  };
}

function serializeProduct(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    imageUrl: row.image_url || "",
    price: fromCents(row.price_cents),
    priceCents: row.price_cents,
    stock: row.stock,
    active: Boolean(row.active),
    seller: {
      id: row.seller_id,
      name: row.seller_name
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

async function openDatabase() {
  ensureDataDir();

  const db = await open({
    filename: DB_FILE,
    driver: sqlite3.Database
  });

  await db.exec("PRAGMA foreign_keys = ON");
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('buyer', 'seller')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seller_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      image_url TEXT,
      price_cents INTEGER NOT NULL CHECK (price_cents > 0),
      stock INTEGER NOT NULL CHECK (stock >= 0),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      UNIQUE(user_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      buyer_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('placed', 'paid', 'shipped', 'delivered', 'cancelled')),
      total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      seller_id INTEGER NOT NULL,
      title_snapshot TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  await seedDatabase(db);
  return db;
}

async function seedDatabase(db) {
  const userCount = await db.get("SELECT COUNT(*) AS total FROM users");
  if (userCount.total === 0) {
    const createdAt = nowIso();
    await db.run(
      "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
      [
        "Comprador Demo",
        "buyer@pulse.local",
        passwordHash("123456"),
        "buyer",
        createdAt
      ]
    );
    await db.run(
      "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
      [
        "Loja Aurora",
        "seller@pulse.local",
        passwordHash("123456"),
        "seller",
        createdAt
      ]
    );
    await db.run(
      "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
      [
        "Loja Rio",
        "seller2@pulse.local",
        passwordHash("123456"),
        "seller",
        createdAt
      ]
    );
  }

  const productCount = await db.get("SELECT COUNT(*) AS total FROM products");
  if (productCount.total === 0) {
    const sellers = await db.all(
      "SELECT id FROM users WHERE role = 'seller' ORDER BY id ASC"
    );
    if (sellers.length >= 2) {
      const createdAt = nowIso();
      const defaultProducts = [
        {
          sellerId: sellers[0].id,
          title: "Fone Bluetooth AirSound X",
          description:
            "Cancelamento de ruido, bateria de 24h e estojo com carga rapida.",
          category: "Eletronicos",
          imageUrl:
            "https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=900&q=80",
          priceCents: 21990,
          stock: 18
        },
        {
          sellerId: sellers[0].id,
          title: "Mouse Gamer Pulse 7D",
          description:
            "Sensor de alta precisao, RGB customizavel e pegada ergonomica.",
          category: "Eletronicos",
          imageUrl:
            "https://images.unsplash.com/photo-1527814050087-3793815479db?auto=format&fit=crop&w=900&q=80",
          priceCents: 14990,
          stock: 25
        },
        {
          sellerId: sellers[1].id,
          title: "Jaqueta Urban Windproof",
          description:
            "Jaqueta leve e resistente a vento com acabamento premium.",
          category: "Moda",
          imageUrl:
            "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=900&q=80",
          priceCents: 19990,
          stock: 14
        },
        {
          sellerId: sellers[1].id,
          title: "Kit Escritorio Home Pro",
          description:
            "Suporte notebook, base ergonomica e organizadores para setup.",
          category: "Casa",
          imageUrl:
            "https://images.unsplash.com/photo-1493663284031-b7e3aefcae8e?auto=format&fit=crop&w=900&q=80",
          priceCents: 28990,
          stock: 8
        }
      ];

      for (const product of defaultProducts) {
        await db.run(
          `INSERT INTO products
            (seller_id, title, description, category, image_url, price_cents, stock, active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [
            product.sellerId,
            product.title,
            product.description,
            product.category,
            product.imageUrl,
            product.priceCents,
            product.stock,
            createdAt,
            createdAt
          ]
        );
      }
    }
  }
}

const dbPromise = openDatabase();

async function getDb() {
  return dbPromise;
}

async function cartSnapshot(db, userId) {
  const rows = await db.all(
    `
    SELECT
      ci.id AS cart_item_id,
      ci.quantity,
      p.id AS product_id,
      p.title,
      p.price_cents,
      p.stock,
      p.active,
      p.image_url,
      p.seller_id,
      u.name AS seller_name
    FROM cart_items ci
    JOIN products p ON p.id = ci.product_id
    JOIN users u ON u.id = p.seller_id
    WHERE ci.user_id = ?
    ORDER BY ci.created_at DESC
  `,
    [userId]
  );

  const items = rows.map((row) => {
    const subtotalCents = row.quantity * row.price_cents;
    return {
      id: row.cart_item_id,
      quantity: row.quantity,
      subtotal: fromCents(subtotalCents),
      subtotalCents,
      product: {
        id: row.product_id,
        title: row.title,
        price: fromCents(row.price_cents),
        priceCents: row.price_cents,
        stock: row.stock,
        active: Boolean(row.active),
        imageUrl: row.image_url || "",
        seller: {
          id: row.seller_id,
          name: row.seller_name
        }
      }
    };
  });

  const totalCents = items.reduce((sum, item) => sum + item.subtotalCents, 0);
  const hasInvalidItems = items.some(
    (item) => !item.product.active || item.quantity > item.product.stock
  );

  return {
    items,
    total: fromCents(totalCents),
    totalCents,
    hasInvalidItems
  };
}

async function orderWithItems(db, orderId) {
  const order = await db.get(
    `
    SELECT
      o.id,
      o.status,
      o.total_cents,
      o.created_at,
      o.updated_at,
      u.id AS buyer_id,
      u.name AS buyer_name,
      u.email AS buyer_email
    FROM orders o
    JOIN users u ON u.id = o.buyer_id
    WHERE o.id = ?
  `,
    [orderId]
  );

  if (!order) {
    return null;
  }

  const items = await db.all(
    `
    SELECT
      oi.id,
      oi.order_id,
      oi.product_id,
      oi.seller_id,
      oi.title_snapshot,
      oi.price_cents,
      oi.quantity,
      u.name AS seller_name
    FROM order_items oi
    JOIN users u ON u.id = oi.seller_id
    WHERE oi.order_id = ?
    ORDER BY oi.id ASC
  `,
    [orderId]
  );

  return {
    id: order.id,
    status: order.status,
    total: fromCents(order.total_cents),
    totalCents: order.total_cents,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    buyer: {
      id: order.buyer_id,
      name: order.buyer_name,
      email: order.buyer_email
    },
    items: items.map((item) => ({
      id: item.id,
      productId: item.product_id,
      title: item.title_snapshot,
      price: fromCents(item.price_cents),
      priceCents: item.price_cents,
      quantity: item.quantity,
      seller: {
        id: item.seller_id,
        name: item.seller_name
      }
    }))
  };
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.session.user) {
      return res.status(401).json({ error: "Voce precisa estar autenticado." });
    }
    if (req.session.user.role !== role) {
      return res.status(403).json({ error: "Permissao insuficiente." });
    }
    return next();
  };
}

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    name: "pulse.market.sid",
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 1000 * 60 * 60 * 8
    }
  })
);

app.use("/assets", express.static(path.join(__dirname, "public")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get(
  "/health",
  asyncHandler(async (_req, res) => {
    const db = await getDb();
    const productCount = await db.get(
      "SELECT COUNT(*) AS total FROM products WHERE active = 1"
    );
    const userCount = await db.get("SELECT COUNT(*) AS total FROM users");
    const orderCount = await db.get("SELECT COUNT(*) AS total FROM orders");

    res.json({
      status: "ok",
      timestamp: nowIso(),
      products: productCount.total,
      users: userCount.total,
      orders: orderCount.total
    });
  })
);

app.get("/api/auth/session", (req, res) => {
  if (!req.session.user) {
    return res.json({ authenticated: false, user: null });
  }
  return res.json({
    authenticated: true,
    user: req.session.user
  });
});

app.post(
  "/api/auth/register",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const name = normalizeText(req.body.name, 80);
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");
    const role = normalizeText(req.body.role || "buyer", 20).toLowerCase();

    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ error: "Nome, e-mail e senha sao obrigatorios." });
    }

    if (!emailIsValid(email)) {
      return res.status(400).json({ error: "E-mail invalido." });
    }

    if (password.length < 6) {
      return res
        .status(400)
        .json({ error: "A senha precisa ter no minimo 6 caracteres." });
    }

    if (!AUTH_ROLES.includes(role)) {
      return res.status(400).json({ error: "Perfil invalido." });
    }

    const existing = await db.get("SELECT id FROM users WHERE email = ?", [email]);
    if (existing) {
      return res.status(409).json({ error: "Ja existe conta com esse e-mail." });
    }

    const createdAt = nowIso();
    const result = await db.run(
      "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
      [name, email, passwordHash(password), role, createdAt]
    );

    const user = await db.get(
      "SELECT id, name, email, role FROM users WHERE id = ?",
      [result.lastID]
    );

    req.session.user = safeUserRow(user);
    return res.status(201).json({
      message: "Conta criada com sucesso.",
      user: req.session.user
    });
  })
);

app.post(
  "/api/auth/login",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({ error: "Informe e-mail e senha." });
    }

    const user = await db.get(
      "SELECT id, name, email, role, password_hash FROM users WHERE email = ?",
      [email]
    );
    if (!user || !passwordMatches(password, user.password_hash)) {
      return res.status(401).json({ error: "Credenciais invalidas." });
    }

    req.session.user = safeUserRow(user);
    return res.json({
      authenticated: true,
      user: req.session.user
    });
  })
);

app.post("/api/auth/logout", (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      return res.status(500).json({ error: "Erro ao encerrar sessao." });
    }
    return res.json({ authenticated: false });
  });
});

app.get(
  "/api/products",
  asyncHandler(async (req, res) => {
    const db = await getDb();

    const q = normalizeText(req.query.q, 120);
    const category = normalizeText(req.query.category, 50);
    const sellerId = toInteger(req.query.sellerId);
    const sort = normalizeText(req.query.sort, 20);

    const clauses = ["p.active = 1"];
    const params = [];

    if (q) {
      clauses.push("(p.title LIKE ? OR p.description LIKE ?)");
      params.push(`%${q}%`, `%${q}%`);
    }

    if (category) {
      clauses.push("p.category = ?");
      params.push(category);
    }

    if (sellerId) {
      clauses.push("p.seller_id = ?");
      params.push(sellerId);
    }

    let orderBy = "p.created_at DESC";
    if (sort === "price_asc") {
      orderBy = "p.price_cents ASC";
    } else if (sort === "price_desc") {
      orderBy = "p.price_cents DESC";
    } else if (sort === "stock_desc") {
      orderBy = "p.stock DESC";
    }

    const products = await db.all(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.category,
        p.image_url,
        p.price_cents,
        p.stock,
        p.active,
        p.seller_id,
        p.created_at,
        p.updated_at,
        u.name AS seller_name
      FROM products p
      JOIN users u ON u.id = p.seller_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY ${orderBy}
      LIMIT 100
    `,
      params
    );

    const categories = await db.all(
      "SELECT DISTINCT category FROM products WHERE active = 1 ORDER BY category ASC"
    );

    return res.json({
      products: products.map(serializeProduct),
      categories: categories.map((row) => row.category)
    });
  })
);

app.get(
  "/api/products/:id",
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const productId = toInteger(req.params.id);
    if (!productId) {
      return res.status(400).json({ error: "ID de produto invalido." });
    }

    const product = await db.get(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.category,
        p.image_url,
        p.price_cents,
        p.stock,
        p.active,
        p.seller_id,
        p.created_at,
        p.updated_at,
        u.name AS seller_name
      FROM products p
      JOIN users u ON u.id = p.seller_id
      WHERE p.id = ? AND p.active = 1
    `,
      [productId]
    );

    if (!product) {
      return res.status(404).json({ error: "Produto nao encontrado." });
    }

    return res.json({ product: serializeProduct(product) });
  })
);

app.post(
  "/api/products",
  requireRole("seller"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const sellerId = req.session.user.id;

    const title = normalizeText(req.body.title, 100);
    const description = normalizeText(req.body.description, 500);
    const category = normalizeText(req.body.category, 50);
    const imageUrl = normalizeText(req.body.imageUrl, 500);
    const priceCents = toCents(req.body.price);
    const stock = toInteger(req.body.stock);

    if (!title || !description || !category) {
      return res
        .status(400)
        .json({ error: "Titulo, descricao e categoria sao obrigatorios." });
    }

    if (!priceCents) {
      return res.status(400).json({ error: "Preco invalido." });
    }

    if (stock === null || stock < 0) {
      return res.status(400).json({ error: "Estoque invalido." });
    }

    const createdAt = nowIso();
    const result = await db.run(
      `
      INSERT INTO products
        (seller_id, title, description, category, image_url, price_cents, stock, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `,
      [
        sellerId,
        title,
        description,
        category,
        imageUrl,
        priceCents,
        stock,
        createdAt,
        createdAt
      ]
    );

    const product = await db.get(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.category,
        p.image_url,
        p.price_cents,
        p.stock,
        p.active,
        p.seller_id,
        p.created_at,
        p.updated_at,
        u.name AS seller_name
      FROM products p
      JOIN users u ON u.id = p.seller_id
      WHERE p.id = ?
    `,
      [result.lastID]
    );

    return res.status(201).json({
      message: "Produto criado com sucesso.",
      product: serializeProduct(product)
    });
  })
);

app.patch(
  "/api/products/:id",
  requireRole("seller"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const sellerId = req.session.user.id;
    const productId = toInteger(req.params.id);

    if (!productId) {
      return res.status(400).json({ error: "ID de produto invalido." });
    }

    const existing = await db.get(
      "SELECT id FROM products WHERE id = ? AND seller_id = ?",
      [productId, sellerId]
    );
    if (!existing) {
      return res
        .status(404)
        .json({ error: "Produto nao encontrado para esse vendedor." });
    }

    const updates = [];
    const values = [];

    if (req.body.title !== undefined) {
      const title = normalizeText(req.body.title, 100);
      if (!title) {
        return res.status(400).json({ error: "Titulo invalido." });
      }
      updates.push("title = ?");
      values.push(title);
    }

    if (req.body.description !== undefined) {
      const description = normalizeText(req.body.description, 500);
      if (!description) {
        return res.status(400).json({ error: "Descricao invalida." });
      }
      updates.push("description = ?");
      values.push(description);
    }

    if (req.body.category !== undefined) {
      const category = normalizeText(req.body.category, 50);
      if (!category) {
        return res.status(400).json({ error: "Categoria invalida." });
      }
      updates.push("category = ?");
      values.push(category);
    }

    if (req.body.imageUrl !== undefined) {
      updates.push("image_url = ?");
      values.push(normalizeText(req.body.imageUrl, 500));
    }

    if (req.body.price !== undefined) {
      const priceCents = toCents(req.body.price);
      if (!priceCents) {
        return res.status(400).json({ error: "Preco invalido." });
      }
      updates.push("price_cents = ?");
      values.push(priceCents);
    }

    if (req.body.stock !== undefined) {
      const stock = toInteger(req.body.stock);
      if (stock === null || stock < 0) {
        return res.status(400).json({ error: "Estoque invalido." });
      }
      updates.push("stock = ?");
      values.push(stock);
    }

    if (req.body.active !== undefined) {
      const active = req.body.active ? 1 : 0;
      updates.push("active = ?");
      values.push(active);
    }

    if (!updates.length) {
      return res.status(400).json({ error: "Nenhum campo para atualizar." });
    }

    updates.push("updated_at = ?");
    values.push(nowIso());
    values.push(productId);
    values.push(sellerId);

    await db.run(
      `UPDATE products SET ${updates.join(", ")} WHERE id = ? AND seller_id = ?`,
      values
    );

    const product = await db.get(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.category,
        p.image_url,
        p.price_cents,
        p.stock,
        p.active,
        p.seller_id,
        p.created_at,
        p.updated_at,
        u.name AS seller_name
      FROM products p
      JOIN users u ON u.id = p.seller_id
      WHERE p.id = ?
    `,
      [productId]
    );

    return res.json({
      message: "Produto atualizado.",
      product: serializeProduct(product)
    });
  })
);

app.get(
  "/api/cart",
  requireRole("buyer"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const cart = await cartSnapshot(db, req.session.user.id);
    return res.json(cart);
  })
);

app.post(
  "/api/cart/items",
  requireRole("buyer"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const userId = req.session.user.id;

    const productId = toInteger(req.body.productId);
    const quantity = toInteger(req.body.quantity ?? 1);

    if (!productId || !quantity || quantity < 1) {
      return res.status(400).json({ error: "Produto ou quantidade invalida." });
    }

    const product = await db.get(
      "SELECT id, stock, active FROM products WHERE id = ?",
      [productId]
    );
    if (!product || !product.active) {
      return res.status(404).json({ error: "Produto indisponivel." });
    }
    if (product.stock < quantity) {
      return res.status(409).json({ error: "Estoque insuficiente." });
    }

    const existing = await db.get(
      "SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?",
      [userId, productId]
    );

    const timestamp = nowIso();
    if (!existing) {
      await db.run(
        "INSERT INTO cart_items (user_id, product_id, quantity, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
        [userId, productId, quantity, timestamp, timestamp]
      );
    } else {
      const nextQuantity = existing.quantity + quantity;
      if (nextQuantity > product.stock) {
        return res
          .status(409)
          .json({ error: "Quantidade ultrapassa o estoque do produto." });
      }
      await db.run(
        "UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ?",
        [nextQuantity, timestamp, existing.id]
      );
    }

    const cart = await cartSnapshot(db, userId);
    return res.status(201).json({
      message: "Carrinho atualizado.",
      cart
    });
  })
);

app.patch(
  "/api/cart/items/:id",
  requireRole("buyer"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const userId = req.session.user.id;
    const itemId = toInteger(req.params.id);
    const quantity = toInteger(req.body.quantity);

    if (!itemId || quantity === null || quantity < 1) {
      return res.status(400).json({ error: "Quantidade invalida." });
    }

    const item = await db.get(
      `
      SELECT ci.id, p.stock
      FROM cart_items ci
      JOIN products p ON p.id = ci.product_id
      WHERE ci.id = ? AND ci.user_id = ?
    `,
      [itemId, userId]
    );
    if (!item) {
      return res.status(404).json({ error: "Item do carrinho nao encontrado." });
    }

    if (quantity > item.stock) {
      return res.status(409).json({ error: "Quantidade acima do estoque." });
    }

    await db.run(
      "UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ? AND user_id = ?",
      [quantity, nowIso(), itemId, userId]
    );

    const cart = await cartSnapshot(db, userId);
    return res.json({
      message: "Item atualizado.",
      cart
    });
  })
);

app.delete(
  "/api/cart/items/:id",
  requireRole("buyer"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const userId = req.session.user.id;
    const itemId = toInteger(req.params.id);

    if (!itemId) {
      return res.status(400).json({ error: "ID do item invalido." });
    }

    const result = await db.run(
      "DELETE FROM cart_items WHERE id = ? AND user_id = ?",
      [itemId, userId]
    );
    if (!result.changes) {
      return res.status(404).json({ error: "Item nao encontrado." });
    }

    const cart = await cartSnapshot(db, userId);
    return res.json({
      message: "Item removido.",
      cart
    });
  })
);

app.post(
  "/api/cart/checkout",
  requireRole("buyer"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const userId = req.session.user.id;

    const cartRows = await db.all(
      `
      SELECT
        ci.id AS cart_item_id,
        ci.quantity,
        p.id AS product_id,
        p.seller_id,
        p.title,
        p.price_cents,
        p.stock,
        p.active
      FROM cart_items ci
      JOIN products p ON p.id = ci.product_id
      WHERE ci.user_id = ?
      ORDER BY ci.id ASC
    `,
      [userId]
    );

    if (!cartRows.length) {
      return res.status(400).json({ error: "Carrinho vazio." });
    }

    for (const row of cartRows) {
      if (!row.active) {
        return res
          .status(409)
          .json({ error: `Produto ${row.title} nao esta mais ativo.` });
      }
      if (row.quantity > row.stock) {
        return res
          .status(409)
          .json({ error: `Estoque insuficiente para ${row.title}.` });
      }
    }

    const totalCents = cartRows.reduce(
      (sum, row) => sum + row.quantity * row.price_cents,
      0
    );
    const timestamp = nowIso();

    let orderId = null;
    try {
      await db.exec("BEGIN IMMEDIATE TRANSACTION");
      const order = await db.run(
        `
        INSERT INTO orders (buyer_id, status, total_cents, created_at, updated_at)
        VALUES (?, 'placed', ?, ?, ?)
      `,
        [userId, totalCents, timestamp, timestamp]
      );
      orderId = order.lastID;

      for (const row of cartRows) {
        const stockUpdate = await db.run(
          "UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock >= ?",
          [row.quantity, timestamp, row.product_id, row.quantity]
        );
        if (!stockUpdate.changes) {
          throw new Error("Falha de estoque no checkout.");
        }

        await db.run(
          `
          INSERT INTO order_items
            (order_id, product_id, seller_id, title_snapshot, price_cents, quantity)
          VALUES (?, ?, ?, ?, ?, ?)
        `,
          [
            orderId,
            row.product_id,
            row.seller_id,
            row.title,
            row.price_cents,
            row.quantity
          ]
        );
      }

      await db.run("DELETE FROM cart_items WHERE user_id = ?", [userId]);
      await db.exec("COMMIT");
    } catch (_error) {
      await db.exec("ROLLBACK");
      return res.status(409).json({
        error: "Nao foi possivel finalizar o pedido. Confira o estoque e tente novamente."
      });
    }

    const order = await orderWithItems(db, orderId);
    return res.status(201).json({
      message: "Pedido realizado com sucesso.",
      order
    });
  })
);

app.get(
  "/api/orders/my",
  requireRole("buyer"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const buyerId = req.session.user.id;

    const orders = await db.all(
      `
      SELECT id, status, total_cents, created_at, updated_at
      FROM orders
      WHERE buyer_id = ?
      ORDER BY created_at DESC
      LIMIT 60
    `,
      [buyerId]
    );

    if (!orders.length) {
      return res.json({ orders: [] });
    }

    const placeholders = orders.map(() => "?").join(", ");
    const ids = orders.map((order) => order.id);
    const items = await db.all(
      `
      SELECT
        oi.id,
        oi.order_id,
        oi.product_id,
        oi.seller_id,
        oi.title_snapshot,
        oi.price_cents,
        oi.quantity,
        u.name AS seller_name
      FROM order_items oi
      JOIN users u ON u.id = oi.seller_id
      WHERE oi.order_id IN (${placeholders})
      ORDER BY oi.id ASC
    `,
      ids
    );

    const groupedItems = new Map();
    for (const item of items) {
      if (!groupedItems.has(item.order_id)) {
        groupedItems.set(item.order_id, []);
      }
      groupedItems.get(item.order_id).push({
        id: item.id,
        productId: item.product_id,
        title: item.title_snapshot,
        price: fromCents(item.price_cents),
        priceCents: item.price_cents,
        quantity: item.quantity,
        seller: {
          id: item.seller_id,
          name: item.seller_name
        }
      });
    }

    return res.json({
      orders: orders.map((order) => ({
        id: order.id,
        status: order.status,
        total: fromCents(order.total_cents),
        totalCents: order.total_cents,
        createdAt: order.created_at,
        updatedAt: order.updated_at,
        items: groupedItems.get(order.id) || []
      }))
    });
  })
);

app.get(
  "/api/seller/products",
  requireRole("seller"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const sellerId = req.session.user.id;

    const products = await db.all(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.category,
        p.image_url,
        p.price_cents,
        p.stock,
        p.active,
        p.seller_id,
        p.created_at,
        p.updated_at,
        u.name AS seller_name
      FROM products p
      JOIN users u ON u.id = p.seller_id
      WHERE p.seller_id = ?
      ORDER BY p.created_at DESC
    `,
      [sellerId]
    );

    return res.json({ products: products.map(serializeProduct) });
  })
);

app.get(
  "/api/seller/orders",
  requireRole("seller"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const sellerId = req.session.user.id;

    const orders = await db.all(
      `
      SELECT
        o.id,
        o.status,
        o.total_cents,
        o.created_at,
        o.updated_at,
        b.id AS buyer_id,
        b.name AS buyer_name,
        b.email AS buyer_email,
        SUM(CASE WHEN oi.seller_id = ? THEN oi.quantity ELSE 0 END) AS units,
        SUM(CASE WHEN oi.seller_id = ? THEN oi.quantity * oi.price_cents ELSE 0 END) AS seller_total_cents
      FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      JOIN users b ON b.id = o.buyer_id
      WHERE oi.seller_id = ?
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT 60
    `,
      [sellerId, sellerId, sellerId]
    );

    if (!orders.length) {
      return res.json({ orders: [] });
    }

    const placeholders = orders.map(() => "?").join(", ");
    const ids = orders.map((order) => order.id);
    const items = await db.all(
      `
      SELECT
        oi.id,
        oi.order_id,
        oi.product_id,
        oi.title_snapshot,
        oi.price_cents,
        oi.quantity
      FROM order_items oi
      WHERE oi.seller_id = ? AND oi.order_id IN (${placeholders})
      ORDER BY oi.id ASC
    `,
      [sellerId, ...ids]
    );

    const groupedItems = new Map();
    for (const item of items) {
      if (!groupedItems.has(item.order_id)) {
        groupedItems.set(item.order_id, []);
      }
      groupedItems.get(item.order_id).push({
        id: item.id,
        productId: item.product_id,
        title: item.title_snapshot,
        price: fromCents(item.price_cents),
        priceCents: item.price_cents,
        quantity: item.quantity
      });
    }

    return res.json({
      orders: orders.map((order) => ({
        id: order.id,
        status: order.status,
        total: fromCents(order.total_cents),
        totalCents: order.total_cents,
        sellerTotal: fromCents(order.seller_total_cents || 0),
        sellerTotalCents: order.seller_total_cents || 0,
        units: order.units || 0,
        createdAt: order.created_at,
        updatedAt: order.updated_at,
        buyer: {
          id: order.buyer_id,
          name: order.buyer_name,
          email: order.buyer_email
        },
        items: groupedItems.get(order.id) || []
      }))
    });
  })
);

app.patch(
  "/api/seller/orders/:id/status",
  requireRole("seller"),
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const sellerId = req.session.user.id;
    const orderId = toInteger(req.params.id);
    const status = normalizeText(req.body.status, 20).toLowerCase();

    if (!orderId || !ORDER_STATUS.includes(status)) {
      return res.status(400).json({ error: "Dados de status invalidos." });
    }

    const belongs = await db.get(
      "SELECT 1 AS ok FROM order_items WHERE order_id = ? AND seller_id = ? LIMIT 1",
      [orderId, sellerId]
    );
    if (!belongs) {
      return res.status(404).json({ error: "Pedido nao encontrado." });
    }

    await db.run(
      "UPDATE orders SET status = ?, updated_at = ? WHERE id = ?",
      [status, nowIso(), orderId]
    );

    const order = await orderWithItems(db, orderId);
    return res.json({
      message: "Status do pedido atualizado.",
      order
    });
  })
);

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Endpoint nao encontrado." });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "Erro interno do servidor." });
});

if (require.main === module) {
  dbPromise
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Marketplace no ar em http://localhost:${PORT}`);
        console.log("Conta buyer demo: buyer@pulse.local / 123456");
        console.log("Conta seller demo: seller@pulse.local / 123456");
      });
    })
    .catch((error) => {
      console.error("Falha ao iniciar banco de dados.", error);
      process.exit(1);
    });
}

module.exports = app;
