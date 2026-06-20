const form = document.querySelector("#quoteForm");
const list = document.querySelector("#campaignList");
const template = document.querySelector("#campaignTemplate");
const message = document.querySelector("#message");
const refreshBtn = document.querySelector("#refreshBtn");
const quotePreview = document.querySelector("#quotePreview");
const money = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
const number = new Intl.NumberFormat("zh-CN");

const statusLabels = {
  quoted: "已报价",
  executing: "执行中",
  settlement_pending: "待确认结算",
  settled: "已结算"
};

function readQuoteForm() {
  const data = new FormData(form);
  return {
    clientName: data.get("clientName").trim(),
    campaignName: data.get("campaignName").trim(),
    channel: data.get("channel"),
    startDate: data.get("startDate"),
    endDate: data.get("endDate"),
    unitPrice: Number(data.get("unitPrice")),
    quotedQuantity: Number(data.get("quotedQuantity"))
  };
}

function updatePreview() {
  const payload = readQuoteForm();
  const total = payload.unitPrice * payload.quotedQuantity;
  quotePreview.textContent = Number.isFinite(total) ? money.format(total) : money.format(0);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "请求失败");
  }
  return data;
}

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle("error", isError);
}

async function loadCampaigns() {
  const data = await request("/api/campaigns");
  renderCampaigns(data.campaigns || []);
}

function renderCampaigns(campaigns) {
  list.textContent = "";
  const counts = { quoted: 0, executing: 0, settlement_pending: 0, settled: 0 };
  campaigns.forEach((item) => {
    counts[item.status] = (counts[item.status] || 0) + 1;
    list.appendChild(renderCampaign(item));
  });
  document.querySelector("#quotedCount").textContent = counts.quoted;
  document.querySelector("#executingCount").textContent = counts.executing;
  document.querySelector("#pendingCount").textContent = counts.settlement_pending;
  document.querySelector("#settledCount").textContent = counts.settled;
}

function formatDateTime(isoString) {
  const date = new Date(isoString);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function loadExecutionLogs(campaignId) {
  const data = await request(`/api/campaigns/${campaignId}/execution-logs`);
  return data.logs || [];
}

function renderHistoryItem(log) {
  const item = document.createElement("div");
  item.className = "history-item";
  item.innerHTML = `
    <span class="history-item-dot"></span>
    <div class="history-item-head">
      <span class="history-item-quantity">
        <span class="old-qty"></span>
        <span class="arrow">→</span>
        <span class="new-qty"></span>
      </span>
      <span class="history-item-time"></span>
    </div>
    <p class="history-item-note"></p>
  `;
  item.querySelector(".old-qty").textContent = number.format(log.oldQuantity);
  item.querySelector(".new-qty").textContent = number.format(log.newQuantity);
  item.querySelector(".history-item-time").textContent = formatDateTime(log.createdAt);
  item.querySelector(".history-item-note").textContent = log.note || "无备注";
  return item;
}

function setupHistoryToggle(node, item) {
  const toggleBtn = node.querySelector(".history-toggle");
  const panel = node.querySelector(".history-panel");
  const list = node.querySelector(".history-list");
  const empty = node.querySelector(".history-empty");
  const countBadge = node.querySelector(".history-count-badge");
  let loaded = false;
  let expanded = false;

  toggleBtn.addEventListener("click", async () => {
    expanded = !expanded;
    toggleBtn.classList.toggle("expanded", expanded);
    panel.hidden = !expanded;

    if (expanded && !loaded) {
      try {
        const logs = await loadExecutionLogs(item.id);
        loaded = true;
        countBadge.textContent = logs.length;
        list.textContent = "";
        if (logs.length === 0) {
          empty.hidden = false;
        } else {
          empty.hidden = true;
          logs.forEach((log) => list.appendChild(renderHistoryItem(log)));
        }
      } catch (error) {
        empty.hidden = false;
        empty.textContent = "加载失败：" + error.message;
      }
    }
  });
}

function renderCampaign(item) {
  const node = template.content.firstElementChild.cloneNode(true);
  node.querySelector("h3").textContent = item.campaignName;
  node.querySelector(".meta").textContent = `${item.clientName} · ${item.channel} · ${item.startDate} 至 ${item.endDate}`;

  const pill = node.querySelector(".status-pill");
  pill.textContent = statusLabels[item.status] || item.status;
  if (item.status === "settlement_pending") pill.classList.add("pending");
  if (item.status === "settled") pill.classList.add("settled");

  node.querySelector(".settlement-amount").textContent = money.format(item.settlementAmount || 0);
  node.querySelector(".quote-amount").textContent = money.format(item.quoteAmount || 0);
  node.querySelector(".unit-price").textContent = money.format(item.unitPrice || 0);
  node.querySelector(".quoted-qty").textContent = number.format(item.quotedQuantity || 0);
  node.querySelector(".executed-qty").textContent = number.format(item.executedQuantity || 0);
  node.querySelector(".note").textContent = item.executionNote || "尚未登记执行说明。";

  const executionForm = node.querySelector(".execution-form");
  const qty = executionForm.elements.executedQuantity;
  const note = executionForm.elements.executionNote;
  qty.value = item.executedQuantity || "";
  note.value = item.executionNote || "";

  const isSettled = item.status === "settled";
  const settledNotice = node.querySelector(".settled-notice");
  if (isSettled) {
    settledNotice.hidden = false;
  } else {
    settledNotice.hidden = true;
  }

  qty.readOnly = isSettled;
  note.readOnly = isSettled;

  node.querySelector(".settle-btn").disabled = isSettled || !item.executedQuantity;
  node.querySelector(".confirm-btn").disabled = item.status !== "settlement_pending";

  executionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await request(`/api/campaigns/${item.id}/execution`, {
        method: "PUT",
        body: JSON.stringify({
          executedQuantity: Number(qty.value),
          executionNote: note.value.trim()
        })
      });
      showMessage("执行数据已保存。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  node.querySelector(".settle-btn").addEventListener("click", async () => {
    try {
      await request(`/api/campaigns/${item.id}/settlement`, { method: "POST", body: "{}" });
      showMessage("结算单已生成。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  node.querySelector(".confirm-btn").addEventListener("click", async () => {
    try {
      await request(`/api/campaigns/${item.id}/confirm`, { method: "POST", body: "{}" });
      showMessage("结算已确认。");
      await loadCampaigns();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  setupHistoryToggle(node, item);

  return node;
}

form.addEventListener("input", updatePreview);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await request("/api/campaigns", {
      method: "POST",
      body: JSON.stringify(readQuoteForm())
    });
    showMessage("报价已创建。");
    await loadCampaigns();
  } catch (error) {
    showMessage(error.message, true);
  }
});

refreshBtn.addEventListener("click", async () => {
  try {
    await loadCampaigns();
    showMessage("数据已刷新。");
  } catch (error) {
    showMessage(error.message, true);
  }
});

updatePreview();
loadCampaigns().catch((error) => showMessage(error.message, true));
