const state = {
  session: {
    authenticated: false,
    user: null
  },
  products: [],
  categories: [],
  cart: {
    items: [],
    total: 0,
    hasInvalidItems: false
  },
  buyerOrders: [],
  sellerProducts: [],
  sellerOrders: []
};

const ORDER_STATUS = ["placed", "paid", "shipped", "delivered", "cancelled"];

const dom = {
  authSection: document.getElementById("authSection"),
  buyerSection: document.getElementById("buyerSection"),
  sellerSection: document.getElementById("sellerSection"),
  sessionLabel: document.getElementById("sessionLabel"),
  logoutButton: document.getElementById("logoutButton"),
  loginForm: document.getElementById("loginForm"),
  registerForm: document.getElementById("registerForm"),
  catalogFilters: document.getElementById("catalogFilters"),
  queryInput: document.getElementById("queryInput"),
  categoryInput: document.getElementById("categoryInput"),
  sortInput: document.getElementById("sortInput"),
  productGrid: document.getElementById("productGrid"),
  categoryShowcase: document.getElementById("categoryShowcase"),
  cartList: document.getElementById("cartList"),
  cartTotal: document.getElementById("cartTotal"),
  checkoutButton: document.getElementById("checkoutButton"),
  ordersList: document.getElementById("ordersList"),
  productForm: document.getElementById("productForm"),
  sellerProducts: document.getElementById("sellerProducts"),
  sellerOrders: document.getElementById("sellerOrders"),
  toast: document.getElementById("toast")
};

function escapeHtml(value) {
  const map = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };
  return String(value ?? "").replace(/[&<>"']/g, (char) => map[char]);
}

function formatMoney(value) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL"
  }).format(Number(value || 0));
}

function notify(message, kind = "info") {
  dom.toast.textContent = message;
  if (kind === "error") {
    dom.toast.style.background = "rgba(132, 38, 19, 0.95)";
    return;
  }
  if (kind === "success") {
    dom.toast.style.background = "rgba(22, 88, 57, 0.95)";
    return;
  }
  dom.toast.style.background = "rgba(20, 35, 28, 0.94)";
}

async function api(path, options = {}) {
  const config = { ...options };
  const headers = { ...(config.headers || {}) };

  if (config.body && typeof config.body !== "string") {
    headers["Content-Type"] = "application/json";
    config.body = JSON.stringify(config.body);
  }

  const response = await fetch(path, { ...config, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Falha na requisicao.");
  }
  return data;
}

function statusChip(status) {
  return `<span class="status-chip status-${escapeHtml(status)}">${escapeHtml(
    status
  )}</span>`;
}

function updateSessionView() {
  if (!state.session.authenticated) {
    dom.sessionLabel.textContent = "Visitante";
    dom.authSection.classList.remove("hidden");
    dom.logoutButton.classList.add("hidden");
    dom.buyerSection.classList.add("hidden");
    dom.sellerSection.classList.add("hidden");
    return;
  }

  const user = state.session.user;
  dom.sessionLabel.textContent = `${user.name} (${user.role})`;
  dom.authSection.classList.add("hidden");
  dom.logoutButton.classList.remove("hidden");

  if (user.role === "buyer") {
    dom.buyerSection.classList.remove("hidden");
    dom.sellerSection.classList.add("hidden");
    return;
  }

  if (user.role === "seller") {
    dom.buyerSection.classList.add("hidden");
    dom.sellerSection.classList.remove("hidden");
  }
}

function categoryOptions(selectedValue) {
  const options = ['<option value="">Todas as categorias</option>'];
  for (const category of state.categories) {
    const selected = category === selectedValue ? "selected" : "";
    options.push(
      `<option value="${escapeHtml(category)}" ${selected}>${escapeHtml(
        category
      )}</option>`
    );
  }
  return options.join("");
}

function categoryEmoji(category) {
  const value = String(category || "").toLowerCase();
  if (value.includes("eletron")) return "💻";
  if (value.includes("moda")) return "👕";
  if (value.includes("casa")) return "🏠";
  if (value.includes("audio") || value.includes("som")) return "🎧";
  if (value.includes("jogo") || value.includes("game")) return "🎮";
  if (value.includes("esporte")) return "🏃";
  return "🛍️";
}

function displayCategoryName(category) {
  const label = String(category || "").trim();
  if (!label) return "Ofertas";
  if (label.length <= 14) return label;
  return `${label.slice(0, 14)}...`;
}

function renderCategoryShowcase() {
  if (!dom.categoryShowcase) {
    return;
  }

  const baseList =
    state.categories.length > 0
      ? state.categories.slice(0, 6)
      : ["Computers", "Mobile", "Drones", "Sale", "Tablets", "Audio"];

  dom.categoryShowcase.innerHTML = baseList
    .map((category, index) => {
      const activeClass = index === 3 ? "active" : "";
      return `
        <article class="category-pill ${activeClass}">
          <span>${categoryEmoji(category)}</span>
          <p>${escapeHtml(displayCategoryName(category))}</p>
        </article>
      `;
    })
    .join("");
}

function canBuy() {
  return Boolean(
    state.session.authenticated && state.session.user && state.session.user.role === "buyer"
  );
}

function renderProducts() {
  if (!state.products.length) {
    dom.productGrid.innerHTML = '<p class="muted">Nenhum produto encontrado.</p>';
    return;
  }

  dom.productGrid.innerHTML = state.products
    .map((product) => {
      const image = product.imageUrl || "https://picsum.photos/700/500?blur=1";
      const disabled = product.stock <= 0 || !canBuy() ? "disabled" : "";
      const label = product.stock <= 0 ? "Sem estoque" : "Adicionar";
      const badge = product.stock < 6 ? "HOT" : "NEW";
      const oldPrice = formatMoney(product.price * 1.25);
      const rating = (4 + ((product.id % 5) * 0.17)).toFixed(1);
      const reviews = 70 + product.id * 13;

      return `
        <article class="product-card">
          <span class="card-badge">${badge}</span>
          <img src="${escapeHtml(image)}" alt="${escapeHtml(product.title)}" loading="lazy" onerror="this.onerror=null;this.src='/assets/images/product-placeholder.svg';" />
          <div class="product-meta">
            <span>${escapeHtml(product.category)}</span>
            <span>${escapeHtml(product.seller.name)}</span>
          </div>
          <h3>${escapeHtml(product.title)}</h3>
          <div class="price-line">
            <strong>${formatMoney(product.price)}</strong>
            <span class="old-price">${oldPrice}</span>
          </div>
          <div class="rating"><span class="stars">★★★★★</span>${rating} (${reviews})</div>
          <p class="muted">Estoque: ${product.stock}</p>
          <button class="add-cart" data-product-id="${product.id}" ${disabled}>${label}</button>
        </article>
      `;
    })
    .join("");
}

function renderCart() {
  if (!state.cart.items.length) {
    dom.cartList.innerHTML = '<p class="muted">Carrinho vazio.</p>';
    dom.cartTotal.textContent = formatMoney(0);
    dom.checkoutButton.disabled = true;
    return;
  }

  dom.cartList.innerHTML = state.cart.items
    .map((item) => {
      const qId = `qty-${item.id}`;
      return `
        <article class="list-item" data-cart-id="${item.id}">
          <h4>${escapeHtml(item.product.title)}</h4>
          <small>${escapeHtml(item.product.seller.name)} | ${formatMoney(
            item.product.price
          )}</small>
          <div class="inline-actions">
            <input id="${qId}" type="number" min="1" max="${item.product.stock}" value="${
              item.quantity
            }" />
            <button class="save-qty" data-item-id="${item.id}" data-input-id="${qId}" type="button">Atualizar</button>
            <button class="ghost remove-item" data-item-id="${item.id}" type="button">Remover</button>
          </div>
        </article>
      `;
    })
    .join("");

  dom.cartTotal.textContent = formatMoney(state.cart.total);
  dom.checkoutButton.disabled =
    !state.cart.items.length || Boolean(state.cart.hasInvalidItems);
}

function renderBuyerOrders() {
  if (!state.buyerOrders.length) {
    dom.ordersList.innerHTML = '<p class="muted">Voce ainda nao tem pedidos.</p>';
    return;
  }

  dom.ordersList.innerHTML = state.buyerOrders
    .map((order) => {
      const items = order.items
        .map(
          (item) =>
            `<li>${escapeHtml(item.title)} x${item.quantity} - ${formatMoney(
              item.price
            )}</li>`
        )
        .join("");

      return `
        <article class="list-item">
          <div class="inline-actions">
            <strong>Pedido #${order.id}</strong>
            ${statusChip(order.status)}
          </div>
          <small>Total: ${formatMoney(order.total)}</small>
          <ul>${items}</ul>
        </article>
      `;
    })
    .join("");
}

function renderSellerProducts() {
  if (!state.sellerProducts.length) {
    dom.sellerProducts.innerHTML = '<p class="muted">Nenhum produto publicado.</p>';
    return;
  }

  dom.sellerProducts.innerHTML = state.sellerProducts
    .map((product) => {
      const stockId = `stock-${product.id}`;
      const activeLabel = product.active ? "Desativar" : "Ativar";
      return `
        <article class="list-item">
          <h4>${escapeHtml(product.title)}</h4>
          <small>${escapeHtml(product.category)} | ${formatMoney(product.price)}</small>
          <div class="inline-actions">
            <input id="${stockId}" type="number" min="0" value="${product.stock}" />
            <button class="save-stock" data-product-id="${product.id}" data-input-id="${stockId}" type="button">Salvar estoque</button>
            <button class="ghost toggle-active" data-product-id="${product.id}" data-active="${product.active}" type="button">${activeLabel}</button>
          </div>
        </article>
      `;
    })
    .join("");
}

function sellerStatusOptions(current) {
  return ORDER_STATUS.map((status) => {
    const selected = status === current ? "selected" : "";
    return `<option value="${status}" ${selected}>${status}</option>`;
  }).join("");
}

function renderSellerOrders() {
  if (!state.sellerOrders.length) {
    dom.sellerOrders.innerHTML = '<p class="muted">Sem pedidos para esta conta.</p>';
    return;
  }

  dom.sellerOrders.innerHTML = state.sellerOrders
    .map((order) => {
      const selectId = `order-status-${order.id}`;
      const items = order.items
        .map(
          (item) =>
            `<li>${escapeHtml(item.title)} x${item.quantity} (${formatMoney(item.price)})</li>`
        )
        .join("");

      return `
        <article class="list-item">
          <div class="inline-actions">
            <strong>Pedido #${order.id}</strong>
            ${statusChip(order.status)}
          </div>
          <small>Comprador: ${escapeHtml(order.buyer.name)} | total da sua loja: ${formatMoney(
            order.sellerTotal
          )}</small>
          <ul>${items}</ul>
          <div class="inline-actions">
            <select id="${selectId}">${sellerStatusOptions(order.status)}</select>
            <button class="save-order-status" data-order-id="${order.id}" data-select-id="${selectId}" type="button">Atualizar status</button>
          </div>
        </article>
      `;
    })
    .join("");
}

async function loadCatalog() {
  const params = new URLSearchParams();
  const q = dom.queryInput.value.trim();
  const category = dom.categoryInput.value.trim();
  const sort = dom.sortInput.value.trim();

  if (q) params.set("q", q);
  if (category) params.set("category", category);
  if (sort) params.set("sort", sort);

  const endpoint = params.toString() ? `/api/products?${params}` : "/api/products";
  const data = await api(endpoint);
  state.products = data.products || [];
  state.categories = data.categories || [];
  dom.categoryInput.innerHTML = categoryOptions(category);
  renderProducts();
  renderCategoryShowcase();
}

async function loadBuyerData() {
  const [cart, orders] = await Promise.all([api("/api/cart"), api("/api/orders/my")]);
  state.cart = cart;
  state.buyerOrders = orders.orders || [];
  renderCart();
  renderBuyerOrders();
}

async function loadSellerData() {
  const [products, orders] = await Promise.all([
    api("/api/seller/products"),
    api("/api/seller/orders")
  ]);
  state.sellerProducts = products.products || [];
  state.sellerOrders = orders.orders || [];
  renderSellerProducts();
  renderSellerOrders();
}

async function refreshAfterAuth() {
  updateSessionView();
  await loadCatalog();
  if (canBuy()) {
    await loadBuyerData();
  }
  if (state.session.user && state.session.user.role === "seller") {
    await loadSellerData();
  }
}

async function bootstrap() {
  try {
    const session = await api("/api/auth/session");
    state.session.authenticated = Boolean(session.authenticated);
    state.session.user = session.user || null;
    await refreshAfterAuth();
    notify("Marketplace pronto.");
  } catch (error) {
    notify(error.message, "error");
  }
}

dom.catalogFilters.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await loadCatalog();
    notify("Catalogo atualizado.");
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.productGrid.addEventListener("click", async (event) => {
  const button = event.target.closest(".add-cart");
  if (!button) return;

  if (!canBuy()) {
    notify("Entre como comprador para adicionar ao carrinho.", "error");
    return;
  }

  try {
    const productId = Number(button.dataset.productId);
    const result = await api("/api/cart/items", {
      method: "POST",
      body: { productId, quantity: 1 }
    });
    state.cart = result.cart;
    renderCart();
    notify("Item adicionado ao carrinho.", "success");
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.cartList.addEventListener("click", async (event) => {
  const saveButton = event.target.closest(".save-qty");
  const removeButton = event.target.closest(".remove-item");

  try {
    if (saveButton) {
      const itemId = Number(saveButton.dataset.itemId);
      const quantityInput = document.getElementById(saveButton.dataset.inputId);
      const quantity = Number(quantityInput.value);
      const result = await api(`/api/cart/items/${itemId}`, {
        method: "PATCH",
        body: { quantity }
      });
      state.cart = result.cart;
      renderCart();
      notify("Quantidade atualizada.", "success");
      return;
    }

    if (removeButton) {
      const itemId = Number(removeButton.dataset.itemId);
      const result = await api(`/api/cart/items/${itemId}`, { method: "DELETE" });
      state.cart = result.cart;
      renderCart();
      notify("Item removido.", "success");
    }
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.checkoutButton.addEventListener("click", async () => {
  try {
    const result = await api("/api/cart/checkout", { method: "POST" });
    notify(`Pedido #${result.order.id} criado com sucesso.`, "success");
    await Promise.all([loadCatalog(), loadBuyerData()]);
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value.trim();

  try {
    const result = await api("/api/auth/login", {
      method: "POST",
      body: { email, password }
    });
    state.session.authenticated = true;
    state.session.user = result.user;
    dom.loginForm.reset();
    await refreshAfterAuth();
    notify(`Bem-vindo, ${result.user.name}.`, "success");
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const payload = {
    name: document.getElementById("registerName").value.trim(),
    email: document.getElementById("registerEmail").value.trim(),
    password: document.getElementById("registerPassword").value.trim(),
    role: document.getElementById("registerRole").value
  };

  try {
    const result = await api("/api/auth/register", {
      method: "POST",
      body: payload
    });
    state.session.authenticated = true;
    state.session.user = result.user;
    dom.registerForm.reset();
    await refreshAfterAuth();
    notify("Conta criada e logada com sucesso.", "success");
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.logoutButton.addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", { method: "POST" });
    state.session.authenticated = false;
    state.session.user = null;
    state.cart = { items: [], total: 0, hasInvalidItems: false };
    state.buyerOrders = [];
    state.sellerOrders = [];
    state.sellerProducts = [];
    await refreshAfterAuth();
    notify("Sessao encerrada.");
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.productForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const payload = {
    title: document.getElementById("productTitle").value.trim(),
    category: document.getElementById("productCategory").value.trim(),
    price: document.getElementById("productPrice").value,
    stock: document.getElementById("productStock").value,
    imageUrl: document.getElementById("productImage").value.trim(),
    description: document.getElementById("productDescription").value.trim()
  };

  try {
    await api("/api/products", { method: "POST", body: payload });
    dom.productForm.reset();
    await Promise.all([loadCatalog(), loadSellerData()]);
    notify("Produto publicado com sucesso.", "success");
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.sellerProducts.addEventListener("click", async (event) => {
  const stockButton = event.target.closest(".save-stock");
  const toggleButton = event.target.closest(".toggle-active");

  try {
    if (stockButton) {
      const productId = Number(stockButton.dataset.productId);
      const input = document.getElementById(stockButton.dataset.inputId);
      await api(`/api/products/${productId}`, {
        method: "PATCH",
        body: { stock: Number(input.value) }
      });
      await Promise.all([loadCatalog(), loadSellerData()]);
      notify("Estoque atualizado.", "success");
      return;
    }

    if (toggleButton) {
      const productId = Number(toggleButton.dataset.productId);
      const current = toggleButton.dataset.active === "true";
      await api(`/api/products/${productId}`, {
        method: "PATCH",
        body: { active: !current }
      });
      await Promise.all([loadCatalog(), loadSellerData()]);
      notify("Status do produto atualizado.", "success");
    }
  } catch (error) {
    notify(error.message, "error");
  }
});

dom.sellerOrders.addEventListener("click", async (event) => {
  const button = event.target.closest(".save-order-status");
  if (!button) return;

  try {
    const orderId = Number(button.dataset.orderId);
    const select = document.getElementById(button.dataset.selectId);
    await api(`/api/seller/orders/${orderId}/status`, {
      method: "PATCH",
      body: { status: select.value }
    });
    await loadSellerData();
    notify("Status do pedido atualizado.", "success");
  } catch (error) {
    notify(error.message, "error");
  }
});

bootstrap();
