const STORE_KEY = "tron_wallet_manager_v1";

const dom = {
  walletList: document.getElementById("walletList"),
  walletTpl: document.getElementById("walletItemTemplate"),
  createWalletBtn: document.getElementById("createWalletBtn"),
  trxBalance: document.getElementById("trxBalance"),
  usdBalance: document.getElementById("usdBalance"),
  trxPrice: document.getElementById("trxPrice"),
  walletAddress: document.getElementById("walletAddress"),
  receiveAddress: document.getElementById("receiveAddress"),
  mnemonic: document.getElementById("mnemonic"),
  copyAddress: document.getElementById("copyAddress"),
  sendForm: document.getElementById("sendForm"),
  toAddress: document.getElementById("toAddress"),
  amount: document.getElementById("amount"),
  txBody: document.getElementById("txBody"),
  refreshTx: document.getElementById("refreshTx"),
  notifications: document.getElementById("notifications"),
};

let state = {
  wallets: [],
  selectedWalletId: null,
  trxPriceUsd: 0,
};

function saveState() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

function loadState() {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw) {
    state = JSON.parse(raw);
  }
}

function notify(text) {
  const now = new Date().toLocaleString("fa-IR");
  const li = document.createElement("li");
  li.textContent = `${now} — ${text}`;
  dom.notifications.prepend(li);
  while (dom.notifications.children.length > 30) dom.notifications.lastChild.remove();
}

function getSelectedWallet() {
  return state.wallets.find((w) => w.id === state.selectedWalletId) || null;
}

function shortAddr(addr) {
  if (!addr) return "-";
  return `${addr.slice(0, 7)}...${addr.slice(-6)}`;
}

function renderWallets() {
  dom.walletList.innerHTML = "";
  for (const w of state.wallets) {
    const node = dom.walletTpl.content.firstElementChild.cloneNode(true);
    const selectBtn = node.querySelector(".wallet-select");
    selectBtn.textContent = `${w.name} (${shortAddr(w.address)})`;
    if (w.id === state.selectedWalletId) selectBtn.classList.add("active");
    selectBtn.onclick = () => {
      state.selectedWalletId = w.id;
      saveState();
      renderAll();
      refreshWalletData();
    };

    node.querySelector(".rename").onclick = () => {
      const newName = prompt("اسم جدید ولت:", w.name);
      if (!newName) return;
      w.name = newName.trim();
      saveState();
      renderWallets();
      notify(`نام ${shortAddr(w.address)} به «${w.name}» تغییر کرد.`);
    };

    node.querySelector(".delete").onclick = () => {
      if (!confirm(`حذف ${w.name}؟`)) return;
      state.wallets = state.wallets.filter((x) => x.id !== w.id);
      if (state.selectedWalletId === w.id) state.selectedWalletId = state.wallets[0]?.id || null;
      saveState();
      renderAll();
      notify(`ولت ${w.name} حذف شد.`);
    };

    dom.walletList.appendChild(node);
  }
}

function renderWalletPanel() {
  const w = getSelectedWallet();
  dom.walletAddress.textContent = w?.address || "-";
  dom.receiveAddress.textContent = w?.address || "-";
  dom.mnemonic.textContent = w?.mnemonic || "-";
}

async function fetchPrice() {
  const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=tron&vs_currencies=usd");
  const data = await res.json();
  state.trxPriceUsd = Number(data?.tron?.usd || 0);
  dom.trxPrice.textContent = state.trxPriceUsd ? `$${state.trxPriceUsd.toFixed(4)}` : "-";
}

async function fetchBalance(address) {
  const res = await fetch(`https://api.trongrid.io/v1/accounts/${address}`);
  const data = await res.json();
  const sun = Number(data?.data?.[0]?.balance || 0);
  return sun / 1_000_000;
}

async function fetchTransactions(address) {
  const res = await fetch(`https://api.trongrid.io/v1/accounts/${address}/transactions?limit=25&order_by=block_timestamp,desc`);
  const data = await res.json();
  return data?.data || [];
}

function deriveWalletFromMnemonic(mnemonic) {
  const path = "m/44'/195'/0'/0/0";
  const hd = ethers.HDNodeWallet.fromPhrase(mnemonic, undefined, path);
  const privateKey = hd.privateKey.replace("0x", "");
  const address = TronWeb.address.fromPrivateKey(privateKey);
  return { privateKey, address };
}

function createWallet() {
  const mnemonic = ethers.Wallet.createRandom().mnemonic.phrase;
  const { privateKey, address } = deriveWalletFromMnemonic(mnemonic);
  const wallet = {
    id: crypto.randomUUID(),
    name: `ولت ${state.wallets.length + 1}`,
    address,
    privateKey,
    mnemonic,
    lastKnownBalance: 0,
  };
  state.wallets.push(wallet);
  state.selectedWalletId = wallet.id;
  saveState();
  renderAll();
  notify(`ولت جدید ساخته شد: ${wallet.name} (${shortAddr(wallet.address)}).`);
  refreshWalletData();
}

function renderTransactions(txs, walletAddress) {
  dom.txBody.innerHTML = "";
  const price = state.trxPriceUsd || 0;

  for (const tx of txs) {
    const contract = tx.raw_data?.contract?.[0]?.parameter?.value;
    const ownerHex = contract?.owner_address;
    const toHex = contract?.to_address;
    const amountSun = Number(contract?.amount || 0);
    const amountTrx = amountSun / 1_000_000;
    const owner = ownerHex ? TronWeb.address.fromHex(ownerHex) : "-";
    const to = toHex ? TronWeb.address.fromHex(toHex) : "-";
    const outgoing = owner === walletAddress;

    const feeSun = Number(tx?.ret?.[0]?.fee || tx?.cost?.net_fee || tx?.cost?.energy_fee || 0);
    const feeTrx = feeSun / 1_000_000;
    const usd = (amountTrx * price).toFixed(2);

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${outgoing ? "برداشت" : "واریز"}</td>
      <td>${amountTrx.toFixed(6)}</td>
      <td>$${usd}</td>
      <td>${feeTrx.toFixed(6)} TRX</td>
      <td class="mono">${outgoing ? to : owner}</td>
      <td>${new Date(tx.block_timestamp).toLocaleString("fa-IR")}</td>
      <td><a target="_blank" href="https://tronscan.org/#/transaction/${tx.txID}">مشاهده</a></td>
    `;
    dom.txBody.appendChild(tr);
  }
}

async function refreshWalletData() {
  const wallet = getSelectedWallet();
  if (!wallet) return;

  try {
    await fetchPrice();
    const balance = await fetchBalance(wallet.address);
    dom.trxBalance.textContent = `${balance.toFixed(6)} TRX`;
    dom.usdBalance.textContent = `$${(balance * state.trxPriceUsd).toFixed(2)}`;

    if (balance !== wallet.lastKnownBalance) {
      const diff = balance - wallet.lastKnownBalance;
      if (wallet.lastKnownBalance !== 0) {
        if (diff > 0) notify(`واریزی جدید برای ${wallet.name}: +${diff.toFixed(6)} TRX | مانده: ${balance.toFixed(6)} TRX`);
        else notify(`برداشت از ${wallet.name}: ${diff.toFixed(6)} TRX | مانده: ${balance.toFixed(6)} TRX`);
      }
      wallet.lastKnownBalance = balance;
      saveState();
    }

    const txs = await fetchTransactions(wallet.address);
    renderTransactions(txs, wallet.address);
  } catch (err) {
    notify(`خطا در بروزرسانی داده‌ها: ${err.message}`);
  }
}

async function sendTransaction(e) {
  e.preventDefault();
  const wallet = getSelectedWallet();
  if (!wallet) return alert("اول یک ولت بسازید.");
  const to = dom.toAddress.value.trim();
  const amount = Number(dom.amount.value);
  if (!to || amount <= 0) return;

  try {
    const tronWeb = new TronWeb({ fullHost: "https://api.trongrid.io", privateKey: wallet.privateKey });
    if (!tronWeb.isAddress(to)) throw new Error("آدرس مقصد معتبر نیست.");

    const amountSun = Math.floor(amount * 1_000_000);
    const tx = await tronWeb.trx.sendTransaction(to, amountSun);

    if (!tx?.result) throw new Error("تراکنش ارسال نشد.");
    notify(`برداشت ثبت شد از ${wallet.name} به ${shortAddr(to)} مقدار ${amount} TRX. TX: ${tx.txid}`);
    dom.sendForm.reset();
    await refreshWalletData();
  } catch (err) {
    notify(`خطا در ارسال: ${err.message}`);
  }
}

function copyAddress() {
  const w = getSelectedWallet();
  if (!w) return;
  navigator.clipboard.writeText(w.address);
  notify(`آدرس ${w.name} کپی شد.`);
}

function renderAll() {
  renderWallets();
  renderWalletPanel();
}

function boot() {
  loadState();
  renderAll();

  dom.createWalletBtn.onclick = createWallet;
  dom.sendForm.onsubmit = sendTransaction;
  dom.copyAddress.onclick = copyAddress;
  dom.refreshTx.onclick = refreshWalletData;

  if (!state.wallets.length) {
    notify("هنوز ولتی وجود ندارد. برای شروع یک ولت بسازید.");
  } else {
    refreshWalletData();
  }

  setInterval(refreshWalletData, 45_000);
}

boot();
