const { ipcRenderer } = require('electron');
const moment = require('moment');

// Global State
let activeTimers = JSON.parse(localStorage.getItem('rentalTimers')) || [];
let fnbProducts = [];
let packages = [];
let currentInterval = null;

// Format Rupiah
const formatRupiah = (number) => {
    return new Intl.NumberFormat('id-ID', {
        style: 'currency', currency: 'IDR', minimumFractionDigits: 0
    }).format(number);
};

window.customAlert = async (msg) => {
    await ipcRenderer.invoke('show-alert', String(msg));
};
window.customConfirm = async (msg) => {
    return await ipcRenderer.invoke('show-confirm', String(msg));
};

// Generate ID
const generateId = () => 'TRX-' + Date.now() + '-' + Math.floor(Math.random() * 1000);

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    window.focus();
    await loadSettings();
    await loadPackages();
    await loadFnbProducts();
    await loadDashboard();
    
    // Auto-fix schema for loyalty stamps on every reload
    await dbRun(`ALTER TABLE members ADD COLUMN loyalty_stamps TEXT`);
    // Auto-fix schema for PS3/PS4 separate balances
    await dbRun(`ALTER TABLE members ADD COLUMN saved_minutes_ps3 INTEGER NOT NULL DEFAULT 0`);
    await dbRun(`ALTER TABLE members ADD COLUMN saved_minutes_ps4 INTEGER NOT NULL DEFAULT 0`);
    
    // Set default dates
    const today = moment().format('YYYY-MM-DD');
    document.getElementById('lama-tanggal').value = today;
    document.getElementById('fnb-tanggal').value = today;
    document.getElementById('filter-date-start').value = moment().startOf('month').format('YYYY-MM-DD');
    document.getElementById('filter-date-end').value = today;
    // Load Timers UI initially
    if(activeTimers.length > 0) {
        const now = Date.now();
        let wasPaused = false;
        activeTimers.forEach(t => {
            if(t.status === 'active') {
                // Jika gap lebih dari 15 detik, anggap mati lampu/app crash
                if((now - t.lastTick) > 15000) {
                    t.status = 'paused';
                    t.lastTick = now; // Sync
                    wasPaused = true;
                }
            }
        });
        if(wasPaused) {
            saveTimers();
            await window.customAlert('Aplikasi baru saja dihidupkan ulang (mati listrik/tertutup).\nSemua timer aktif telah di-PAUSE secara otomatis agar waktu tidak terbuang.');
        }
        renderTimers();
    }

    // Start Timer loop for active rentals
    currentInterval = setInterval(updateTimersUI, 1000);
});

// Navigation
const navLinks = document.querySelectorAll('.nav-links li');
const tabContents = document.querySelectorAll('.tab-content');
const pageTitle = document.getElementById('page-title');
const pageSubtitle = document.getElementById('page-subtitle');

const pageInfo = {
    'dashboard': { title: 'Dashboard', subtitle: 'Ringkasan aktivitas hari ini.' },
    'sewa-ps': { title: 'Rental PS', subtitle: 'Manajemen penyewaan PlayStation dan Timer.' },
    'save-waktu': { title: 'Save Waktu', subtitle: 'Manajemen sisa waktu pelanggan.' },
    'makanan': { title: 'F&B (Makanan)', subtitle: 'Penjualan makanan dan minuman.' },
    'data-lama': { title: 'Input Data Lama', subtitle: 'Masukkan transaksi manual (dari buku).' },
    'laporan': { title: 'Laporan Keuangan', subtitle: 'Rekapitulasi dan ekspor data.' },
    'pengaturan': { title: 'Pengaturan', subtitle: 'Konfigurasi aplikasi dan database.' }
};

navLinks.forEach(link => {
    link.addEventListener('click', async () => {
        navLinks.forEach(n => n.classList.remove('active'));
        tabContents.forEach(t => t.classList.remove('active'));

        link.classList.add('active');
        const target = link.getAttribute('data-target');
        document.getElementById(target).classList.add('active');

        pageTitle.innerHTML = pageInfo[target].title;
        pageSubtitle.innerHTML = pageInfo[target].subtitle;

        // On Tab Changed events
        if (target === 'dashboard') await loadDashboard();
        if (target === 'laporan') await loadLaporan();
        if (target === 'sewa-ps') await updateSewaForm();
        if (target === 'save-waktu') await loadMembers();
        if (target === 'makanan') await loadFnbToday();
    });
});

// Dashboard panel toggling
window.toggleDashboardPanel = (type) => {
    const btnGuest = document.getElementById('btn-toggle-guest');
    const btnMember = document.getElementById('btn-toggle-member');
    const panelGuest = document.getElementById('panel-guest');
    const panelMember = document.getElementById('panel-member');
    
    // Maintain solid opacity (no blur/low opacity)
    btnGuest.style.opacity = '1';
    btnMember.style.opacity = '1';

    if(type === 'guest') {
        panelGuest.style.display = 'block';
        panelMember.style.display = 'none';
        
        btnGuest.classList.add('active-glow');
        btnMember.classList.remove('active-glow');
    } else {
        panelGuest.style.display = 'none';
        panelMember.style.display = 'block';
        
        btnGuest.classList.remove('active-glow');
        btnMember.classList.add('active-glow');
    }
};

// --- DATABASE HELPERS ---
async function dbRun(query, params = []) {
    return await ipcRenderer.invoke('db-run', query, params);
}
async function dbGet(query, params = []) {
    const res = await ipcRenderer.invoke('db-get', query, params);
    return res.result;
}
async function dbAll(query, params = []) {
    const res = await ipcRenderer.invoke('db-all', query, params);
    return res.result;
}

// --- SETTINGS ---
async function loadSettings() {
    const settings = await dbAll('SELECT * FROM settings');
    const settingsMap = {};
    settings.forEach(s => settingsMap[s.key] = s.value);
    
    if(settingsMap['rental_name']) {
        document.getElementById('app-brand-name').innerText = settingsMap['rental_name'];
        document.getElementById('set-nama-rental').value = settingsMap['rental_name'];
    }
    if(settingsMap['address']) document.getElementById('set-alamat').value = settingsMap['address'];
    if(settingsMap['whatsapp']) document.getElementById('set-wa').value = settingsMap['whatsapp'];
}

document.getElementById('form-setting-umum').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nama = document.getElementById('set-nama-rental').value;
    const alamat = document.getElementById('set-alamat').value;
    const wa = document.getElementById('set-wa').value;
    
    await dbRun(`UPDATE settings SET value = ? WHERE key = 'rental_name'`, [nama]);
    await dbRun(`UPDATE settings SET value = ? WHERE key = 'address'`, [alamat]);
    await dbRun(`UPDATE settings SET value = ? WHERE key = 'whatsapp'`, [wa]);
    
    document.getElementById('app-brand-name').innerText = nama;
    await window.customAlert('Pengaturan berhasil disimpan!');
});

// --- PACKAGES ---
async function loadPackages() {
    packages = await dbAll('SELECT * FROM packages ORDER BY hours ASC');
    renderPackagesSettings();
    updateSewaForm();
}

function renderPackagesSettings() {
    const listPs3 = document.getElementById('list-paket-ps3');
    const listPs4 = document.getElementById('list-paket-ps4');
    listPs3.innerHTML = ''; listPs4.innerHTML = '';
    
    packages.forEach(p => {
        const li = document.createElement('li');
        li.innerHTML = `
            <span>${p.hours} Jam - ${formatRupiah(p.price)}</span>
            <button class="btn-delete-item" onclick="deletePackage(${p.id})"><i class="fa-solid fa-trash"></i></button>
        `;
        if(p.type === 'PS3') listPs3.appendChild(li);
        else listPs4.appendChild(li);
    });
}

document.getElementById('form-paket-ps3').addEventListener('submit', async (e) => {
    e.preventDefault();
    const jam = document.getElementById('p3-jam').value;
    const harga = document.getElementById('p3-harga').value;
    await addPackage('PS3', jam, harga);
    e.target.reset();
});

document.getElementById('form-paket-ps4').addEventListener('submit', async (e) => {
    e.preventDefault();
    const jam = document.getElementById('p4-jam').value;
    const harga = document.getElementById('p4-harga').value;
    await addPackage('PS4', jam, harga);
    e.target.reset();
});

async function addPackage(type, hours, price) {
    try {
        await dbRun(`INSERT INTO packages (type, hours, price) VALUES (?, ?, ?)`, [type, hours, price]);
        await loadPackages();
    } catch (e) {
        await window.customAlert('Gagal menambah paket (Mungkin sudah ada).');
    }
}

window.deletePackage = async (id) => {
    if(await window.customConfirm('Hapus paket ini?')) {
        await dbRun(`DELETE FROM packages WHERE id = ?`, [id]);
        await loadPackages();
    }
};

// --- F&B PRODUCTS ---
async function loadFnbProducts() {
    fnbProducts = await dbAll('SELECT * FROM fnb_products ORDER BY name ASC');
    
    // Setting list
    const list = document.getElementById('list-master-fnb');
    if (list) {
        list.innerHTML = '';
        fnbProducts.forEach(p => {
            const li = document.createElement('li');
            li.innerHTML = `
                <span>${p.name} - ${formatRupiah(p.price)}</span>
                <button class="btn-delete-item" onclick="deleteFnbProduct(${p.id})"><i class="fa-solid fa-trash"></i></button>
            `;
            list.appendChild(li);
        });
    }
}

const formMasterFnb = document.getElementById('form-master-fnb');
if (formMasterFnb) {
    formMasterFnb.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nama = document.getElementById('mf-nama').value;
        const harga = document.getElementById('mf-harga').value;
        try {
            await dbRun(`INSERT INTO fnb_products (name, price) VALUES (?, ?)`, [nama, harga]);
            await loadFnbProducts();
            e.target.reset();
        } catch (e) {
            await window.customAlert('Gagal menambah (Nama produk mungkin sudah ada).');
        }
    });
}

window.deleteFnbProduct = async (id) => {
    if(await window.customConfirm('Hapus produk ini?')) {
        await dbRun(`DELETE FROM fnb_products WHERE id = ?`, [id]);
        await loadFnbProducts();
    }
};

// --- DASHBOARD ---
async function loadDashboard() {
    await loadMembers();
}

// --- RENTAL PS (SEWA) ---
async function updateSewaForm() {
    const konsol = document.getElementById('sewa-konsol').value;
    const selectPaket = document.getElementById('sewa-paket');
    selectPaket.innerHTML = '<option value="">-- Pilih Paket --</option>';
    
    packages.filter(p => p.type === konsol).forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.dataset.hours = p.hours;
        opt.dataset.price = p.price;
        opt.innerText = `${p.hours} Jam - ${formatRupiah(p.price)}`;
        selectPaket.appendChild(opt);
    });

    calculateSewaTotal();
}

document.getElementById('sewa-konsol').addEventListener('change', updateSewaForm);
document.getElementById('sewa-paket').addEventListener('change', calculateSewaTotal);

// --- TAB RENTAL LOGIC DELETED (UI CHANGED TO SIDE BY SIDE) ---

// --- GUEST RENTAL LOGIC ---

function calculateSewaTotal() {
    const paketOpt = document.getElementById('sewa-paket').selectedOptions[0];
    
    let price = 0;
    let totalMinutes = 0;

    if (paketOpt && paketOpt.value !== "") {
        price = parseInt(paketOpt.dataset.price);
        totalMinutes += parseInt(paketOpt.dataset.hours) * 60;
    }

    document.getElementById('sewa-harga-display').innerText = formatRupiah(price);
    
    // Format minutes to hours/minutes
    if(totalMinutes > 0) {
        const h = Math.floor(totalMinutes / 60);
        const m = totalMinutes % 60;
        let str = '';
        if(h>0) str += `${h} Jam `;
        if(m>0) str += `${m} Menit`;
        if(str === '') str = '0 Menit';
        document.getElementById('sewa-waktu-display').innerText = str;
    } else {
        document.getElementById('sewa-waktu-display').innerText = '0 Menit';
    }
}

document.getElementById('form-sewa').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const konsol = document.getElementById('sewa-konsol').value;
    const paketId = document.getElementById('sewa-paket').value;
    let nama = document.getElementById('sewa-nama').value;
    const useTimer = true; // Hardcode to true since we hid the checkbox
    
    const paketOpt = document.getElementById('sewa-paket').selectedOptions[0];
    
    if(!paketId) return await window.customAlert('Pilih paket waktu terlebih dahulu!');
    
    let hours = 0;
    let price = 0;
    if (paketOpt && paketOpt.value !== "") {
        hours = parseInt(paketOpt.dataset.hours);
        price = parseInt(paketOpt.dataset.price);
    }
    
    if(!nama) nama = 'Guest';
    
    const totalMinutes = (hours * 60);
    if(totalMinutes === 0) return await window.customAlert('Waktu tidak boleh 0');

    const notes = `${konsol} - ${hours} Jam`;
    const date = moment().format('YYYY-MM-DD');
    const time = moment().format('HH:mm');
    const trxId = generateId();
    
    // Insert Transaction
    await dbRun(`INSERT INTO transactions (id, date, time, customer_name, type, console_type, package_id, amount, status, notes, member_id) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [trxId, date, time, nama, 'rental', konsol, paketId, price, 'Lunas', notes, null]
    );

    // Timer Logic
    if(useTimer) {
        activeTimers.push({
            console: konsol,
            customerName: nama,
            remainingSeconds: totalMinutes * 60,
            totalSeconds: totalMinutes * 60,
            status: 'active',
            lastTick: Date.now(),
            memberId: null,
            transactionId: trxId
        });
        renderTimers();
        saveTimers();
    }
    
    e.target.reset();
    calculateSewaTotal();
    await window.customAlert('Rental Guest berhasil ditambahkan!');
    if (await window.customConfirm('Apakah Anda ingin mencetak struk pembayaran?')) {
        await printReceipt(trxId);
    }
});

// --- MEMBER RENTAL LOGIC MOVED TO TABLE IN UI ---

// --- TIMERS UI & LOGIC ---
function updateTimersUI() {
    const now = Date.now();
    let needsRender = false;

    activeTimers.forEach(t => {
        if(t.status === 'active') {
            const elapsed = Math.floor((now - t.lastTick) / 1000);
            if(elapsed > 0) {
                t.remainingSeconds -= elapsed;
                t.lastTick += elapsed * 1000;
                needsRender = true;
                
                if(t.remainingSeconds <= 0) {
                    t.remainingSeconds = 0;
                    t.status = 'done';
                    // Optional: Play sound or system notification here
                }
            }
        } else if (t.status === 'paused') {
            // Keep lastTick synced so it doesn't jump when resumed
            t.lastTick = now;
        }
    });

    if(needsRender) {
        renderTimers();
        saveTimers();
    }
}

function saveTimers() {
    localStorage.setItem('rentalTimers', JSON.stringify(activeTimers));
}

function formatTimeLeft(seconds) {
    if(seconds <= 0) return "00:00:00";
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2,'0')}:${m.toString().padStart(2,'0')}:${s.toString().padStart(2,'0')}`;
}

function renderTimers() {
    const container = document.getElementById('active-timers-container');
    container.innerHTML = '';
    
    if(activeTimers.length === 0) {
        container.innerHTML = '<p style="color:var(--text-muted);">Tidak ada PS yang sedang aktif.</p>';
        return;
    }

    activeTimers.forEach((t, index) => {
        const card = document.createElement('div');
        card.className = `timer-card ${t.status}`;
        
        let statusText = 'Berjalan';
        if(t.status === 'paused') statusText = 'Jeda';
        if(t.status === 'done') statusText = 'Waktu Habis';

        const consoleColor = t.console === 'PS3' ? 'var(--primary)' : 'var(--secondary)';
        const consoleBg = t.console === 'PS3' ? 'rgba(255, 0, 127, 0.12)' : 'rgba(0, 240, 255, 0.12)';

        card.innerHTML = `
            <div class="timer-header">
                <span class="timer-console" style="color: ${consoleColor};">${t.console}</span>
                <span class="timer-status ${t.status}">${statusText}</span>
            </div>
            <div class="timer-info" style="margin-bottom: 10px;">
                <span style="font-size: 1.15rem; font-weight: 700; color: ${consoleColor}; display: block; text-align: center; background: ${consoleBg}; padding: 8px; border-radius: 6px; border: 1px solid ${t.console === 'PS3' ? 'rgba(255, 0, 127, 0.25)' : 'rgba(0, 240, 255, 0.25)'};">
                    <i class="fa-solid fa-gamepad"></i> ${t.console} - ${t.customerName}
                </span>
            </div>
            <div class="timer-time">${formatTimeLeft(t.remainingSeconds)}</div>
            <div class="timer-controls">
                ${t.status === 'active' ? `<button class="timer-btn btn-pause" onclick="timerAction(${index}, 'pause')"><i class="fa-solid fa-pause"></i></button>` : ''}
                ${t.status === 'paused' ? `<button class="timer-btn btn-resume" onclick="timerAction(${index}, 'resume')"><i class="fa-solid fa-play"></i></button>` : ''}
                ${t.status !== 'done' ? `<button class="timer-btn btn-edit" onclick="openEditTimer(${index})"><i class="fa-solid fa-pen"></i></button>` : ''}
                ${t.memberId && t.status !== 'done' ? `<button class="timer-btn btn-success" onclick="openTopupActiveTimer(${index})"><i class="fa-solid fa-plus"></i></button>` : ''}
                ${t.transactionId ? `<button class="timer-btn" style="background-color: var(--secondary); color: black; flex: 0 0 auto; width: 35px;" onclick="window.printReceipt('${t.transactionId}')" title="Cetak Struk"><i class="fa-solid fa-print"></i></button>` : ''}
                <button class="timer-btn btn-stop" onclick="timerAction(${index}, 'stop')" title="Selesai & Simpan"><i class="fa-solid fa-save"></i> Save</button>
                <button class="timer-btn btn-danger" style="background-color: var(--danger); color: white;" onclick="timerAction(${index}, 'delete')" title="Hapus Tanpa Simpan"><i class="fa-solid fa-trash"></i></button>
            </div>
        `;
        container.appendChild(card);
    });
}

window.timerAction = async (index, action) => {
    const t = activeTimers[index];
    if(action === 'pause') {
        t.status = 'paused';
    } else if(action === 'resume') {
        t.status = 'active';
        t.lastTick = Date.now();
    } else if(action === 'stop') {
        if(await window.customConfirm('Akhiri sesi ini? (Sisa waktu > 1 Menit akan otomatis disimpan ke saldo member)')) {
            if(t.memberId && t.remainingSeconds > 60) {
                const mins = Math.floor(t.remainingSeconds / 60);
                const savedCol = t.console === 'PS3' ? 'saved_minutes_ps3' : 'saved_minutes_ps4';
                await dbRun(`UPDATE members SET ${savedCol} = ${savedCol} + ? WHERE id = ?`, [mins, t.memberId]);
                await window.customAlert(`Sisa waktu ${mins} Menit berhasil disimpan kembali ke saldo ${t.console} member!`);
            }
            activeTimers.splice(index, 1);
            loadDashboard();
        }
    } else if(action === 'delete') {
        if(await window.customConfirm('Hapus timer ini secara langsung tanpa menyimpan sisa waktu?')) {
            activeTimers.splice(index, 1);
            loadDashboard();
        }
    }
    renderTimers();
    saveTimers();
};

let editingTimerIndex = -1;
window.openEditTimer = (index) => {
    editingTimerIndex = index;
    const t = activeTimers[index];
    document.getElementById('edit-sisa-waktu').value = Math.floor(t.remainingSeconds / 60);
    document.getElementById('edit-timer-modal').classList.add('active');
};

document.getElementById('btn-cancel-edit-timer').addEventListener('click', () => {
    document.getElementById('edit-timer-modal').classList.remove('active');
});

document.getElementById('btn-save-edit-timer').addEventListener('click', () => {
    const newVal = document.getElementById('edit-sisa-waktu').value;
    if(newVal !== "" && editingTimerIndex >= 0) {
        activeTimers[editingTimerIndex].remainingSeconds = parseInt(newVal) * 60;
        activeTimers[editingTimerIndex].status = 'active';
        activeTimers[editingTimerIndex].lastTick = Date.now();
        renderTimers();
        saveTimers();
        document.getElementById('edit-timer-modal').classList.remove('active');
    }
});


// --- FNB (MAKANAN) ---
document.getElementById('fnb-harga').addEventListener('input', calculateFnb);
document.getElementById('fnb-qty').addEventListener('input', calculateFnb);

function calculateFnb() {
    const qty = document.getElementById('fnb-qty').value;
    const price = document.getElementById('fnb-harga').value;
    if(price !== "" && qty > 0) {
        const total = parseInt(price) * parseInt(qty);
        document.getElementById('fnb-total-display').innerText = formatRupiah(total);
    } else {
        document.getElementById('fnb-total-display').innerText = "Rp 0";
    }
}

document.getElementById('form-fnb').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('fnb-nama').value;
    const price = parseInt(document.getElementById('fnb-harga').value);
    const qty = parseInt(document.getElementById('fnb-qty').value);
    
    if(!name || isNaN(price)) return await window.customAlert('Masukkan nama produk dan harga!');
    
    const total = price * qty;
    
    const date = document.getElementById('fnb-tanggal').value || moment().format('YYYY-MM-DD');
    const time = moment().format('HH:mm');
    const trxId = generateId();
    
    await dbRun(`INSERT INTO transactions (id, date, time, type, amount, status, notes) 
                VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [trxId, date, time, 'fnb', total, 'Lunas', `${name} (x${qty})`]
    );
    
    await dbRun(`INSERT INTO fnb_transaction_details (transaction_id, product_name, qty, price, total) VALUES (?, ?, ?, ?, ?)`,
        [trxId, name, qty, price, total]
    );
    
    e.target.reset();
    document.getElementById('fnb-harga').value = "";
    document.getElementById('fnb-tanggal').value = moment().format('YYYY-MM-DD');
    document.getElementById('fnb-total-display').innerText = "Rp 0";
    await loadFnbToday();
    await loadDashboard();
    await window.customAlert('Penjualan F&B berhasil disimpan!');
    if (await window.customConfirm('Apakah Anda ingin mencetak struk pembayaran?')) {
        await printReceipt(trxId);
    }
});

async function loadFnbToday() {
    const today = moment().format('YYYY-MM-DD');
    const tbody = document.getElementById('table-fnb-today');
    tbody.innerHTML = '';
    
    const trxs = await dbAll(`SELECT * FROM transactions WHERE type = 'fnb' AND date = ? ORDER BY time DESC`, [today]);
    
    if(trxs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;">Belum ada penjualan hari ini</td></tr>`;
        return;
    }
    
    trxs.forEach(t => {
        tbody.innerHTML += `
            <tr>
                <td>${t.time}</td>
                <td>${t.notes.split(' (x')[0]}</td>
                <td>${t.notes.match(/\(x(\d+)\)/)?.[1] || 1}</td>
                <td style="font-weight:600;">${formatRupiah(t.amount)}</td>
                <td>
                    <button class="btn-delete-item" onclick="deleteTransaction('${t.id}')"><i class="fa-solid fa-trash"></i></button>
                </td>
            </tr>
        `;
    });
}

window.deleteTransaction = async (id) => {
    if(await window.customConfirm('Hapus transaksi ini? (Data akan dihapus permanen)')) {
        await dbRun(`DELETE FROM transactions WHERE id = ?`, [id]);
        await dbRun(`DELETE FROM fnb_transaction_details WHERE transaction_id = ?`, [id]);
        await loadFnbToday();
        await loadDashboard();
        await loadLaporan();
    }
};

// --- DATA MEMBER (REPLACES SAVE WAKTU) ---
window.openAddMemberModal = () => {
    document.getElementById('add-member-modal').classList.add('active');
};

document.getElementById('btn-cancel-add-member').addEventListener('click', () => {
    document.getElementById('add-member-modal').classList.remove('active');
});

document.getElementById('form-member').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nama = document.getElementById('member-nama').value;
    const hp = document.getElementById('member-hp').value;
    const date = moment().format('YYYY-MM-DD');
    
    // Check duplicate name
    const existing = await dbGet(`SELECT id FROM members WHERE LOWER(name) = LOWER(?)`, [nama]);
    if(existing) {
        return await window.customAlert('Nama member sudah terdaftar! Harap gunakan nama lain atau tambahkan angka (misal: ' + nama + ' 2).');
    }
    
    await dbRun(`INSERT INTO members (name, phone, created_at) VALUES (?, ?, ?)`, [nama, hp, date]);
    
    e.target.reset();
    await loadMembers();
    document.getElementById('add-member-modal').classList.remove('active');
    await window.customAlert('Member berhasil didaftarkan!');
});

async function loadMembers() {
    const tbodyDashboard = document.getElementById('table-member-dashboard');
    const tbodyPage = document.getElementById('table-member-page');
    if(tbodyDashboard) tbodyDashboard.innerHTML = '';
    if(tbodyPage) tbodyPage.innerHTML = '';
    
    const membersList = await dbAll(`SELECT * FROM members ORDER BY name ASC`);
    
    if(membersList.length === 0) {
        const emptyRow = `<tr><td colspan="4" style="text-align:center;">Belum ada member</td></tr>`;
        if(tbodyDashboard) tbodyDashboard.innerHTML = emptyRow;
        if(tbodyPage) tbodyPage.innerHTML = emptyRow;
        return;
    }
    
    let rowsHTML = '';
    membersList.forEach(m => {
        let stamps = [];
        try {
            stamps = m.loyalty_stamps ? JSON.parse(m.loyalty_stamps) : Array(20).fill(false);
        } catch(e) {
            stamps = Array(20).fill(false);
        }
        
        let stampsHTML = '<div class="loyalty-container" style="display: flex; align-items: center; gap: 8px;">';
        stampsHTML += '<div style="display: grid; grid-template-columns: repeat(10, 1fr); gap: 4px;">';
        for(let i=0; i<20; i++) {
            let isChecked = stamps[i] ? 'checked' : '';
            let isMilestone = (i === 9 || i === 19) ? 'milestone' : '';
            let icon = (i === 9 || i === 19) ? 'fa-star' : 'fa-check';
            stampsHTML += `<div class="loyalty-box ${isChecked} ${isMilestone}" onclick="toggleLoyalty(${m.id}, ${i})"><i class="fa-solid ${icon}"></i></div>`;
        }
        stampsHTML += '</div>';
        stampsHTML += `<button class="btn-danger" style="padding: 4px 8px; font-size: 10px; border-radius: 4px;" onclick="resetLoyalty(${m.id})" title="Reset Absen"><i class="fa-solid fa-rotate-left"></i></button>`;
        stampsHTML += '</div>';

        rowsHTML += `
            <tr>
                <td>
                    <strong>${m.name}</strong>
                    <div style="margin-top: 8px;">${stampsHTML}</div>
                </td>
                <td>${m.phone || '-'}</td>
                <td>
                    <div style="font-size:0.95rem; font-weight:700;">
                        <span style="color:var(--primary);">PS3: ${m.saved_minutes_ps3 || 0} Mnt</span><br>
                        <span style="color:var(--secondary);">PS4: ${m.saved_minutes_ps4 || 0} Mnt</span>
                    </div>
                </td>
                <td>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <button class="btn-primary" style="padding: 6px 12px; font-size: 0.9rem; background: var(--secondary); margin: 0;" onclick="openTopupModalMember(${m.id}, '${m.name}', ${m.saved_minutes_ps3 || 0}, ${m.saved_minutes_ps4 || 0})">
                            <i class="fa-solid fa-play"></i> Start
                        </button>
                        <button class="btn-danger" style="padding: 6px 12px; font-size: 0.9rem; margin: 0;" onclick="deleteMember(${m.id})">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    });
    
    if(tbodyDashboard) tbodyDashboard.innerHTML = rowsHTML;
    if(tbodyPage) tbodyPage.innerHTML = rowsHTML;
}

function handleSearch(inputId, tableId) {
    const el = document.getElementById(inputId);
    if(el) {
        el.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase();
            const rows = document.querySelectorAll(`#${tableId} tr`);
            rows.forEach(row => {
                const nameCell = row.querySelector('td strong');
                if(!nameCell) return;
                const name = nameCell.innerText.toLowerCase();
                if(name.includes(term)) {
                    row.style.display = '';
                } else {
                    row.style.display = 'none';
                }
            });
        });
    }
}

handleSearch('search-member-dashboard', 'table-member-dashboard');
handleSearch('search-member-page', 'table-member-page');

window.toggleLoyalty = async (id, index) => {
    try {
        const member = await dbGet(`SELECT loyalty_stamps FROM members WHERE id = ?`, [id]);
        let stamps = Array(20).fill(false);
        try {
            if(member && member.loyalty_stamps) stamps = JSON.parse(member.loyalty_stamps);
        } catch(e) {}
        
        stamps[index] = !stamps[index];
        const res = await dbRun(`UPDATE members SET loyalty_stamps = ? WHERE id = ?`, [JSON.stringify(stamps), id]);
        
        if (res && res.success === false) {
            throw new Error(res.error);
        }
        
        await loadMembers();
    } catch (err) {
        await window.customAlert("Gagal klik loyalti: " + err.message + "\n\nSistem sedang mencoba memperbarui otomatis, silakan coba klik lagi!");
        // Force alter table if it failed
        await dbRun(`ALTER TABLE members ADD COLUMN loyalty_stamps TEXT`);
    }
};

window.resetLoyalty = async (id) => {
    if(await window.customConfirm('Reset semua absen/loyalti member ini kembali ke 0?')) {
        try {
            let stamps = Array(20).fill(false);
            await dbRun(`UPDATE members SET loyalty_stamps = ? WHERE id = ?`, [JSON.stringify(stamps), id]);
            await loadMembers();
        } catch (err) {
            await window.customAlert("Gagal reset: " + err.message);
        }
    }
};

window.deleteMember = async (id) => {
    if(await window.customConfirm('Hapus member ini? (Data akan dihapus permanen)')) {
        await dbRun(`DELETE FROM members WHERE id = ?`, [id]);
        
        // Hapus juga timer aktif yang memakai member ini
        let timerDeleted = false;
        activeTimers = activeTimers.filter(t => {
            if (t.memberId === id) {
                timerDeleted = true;
                return false;
            }
            return true;
        });
        
        if (timerDeleted) {
            localStorage.setItem('rentalTimers', JSON.stringify(activeTimers));
            await loadDashboard();
        }
        
        await loadMembers();
    }
};

// --- TOPUP MODAL LOGIC ---
let topupTarget = null; // { type: 'member' | 'timer', id: memberId | timerIndex }

window.openTopupModalMember = (memberId, memberName, ps3Minutes = 0, ps4Minutes = 0) => {
    topupTarget = { type: 'member', id: memberId, name: memberName, ps3Minutes, ps4Minutes };
    const konsol = document.getElementById('topup-konsol').value;
    const saldo = konsol === 'PS3' ? ps3Minutes : ps4Minutes;
    document.getElementById('topup-desc').innerText = `Mulai Rental: ${memberName} (Saldo ${konsol}: ${saldo} Mnt)`;
    populateTopupPackages();
    document.getElementById('topup-modal').classList.add('active');
};

window.openTopupActiveTimer = (timerIndex) => {
    const t = activeTimers[timerIndex];
    topupTarget = { type: 'timer', id: timerIndex, memberId: t.memberId, name: t.customerName, console: t.console };
    document.getElementById('topup-desc').innerText = `Tambah Waktu untuk: ${t.customerName} (${t.console})`;
    document.getElementById('topup-konsol').value = t.console;
    document.getElementById('topup-konsol').disabled = true; // Lock console
    populateTopupPackages();
    document.getElementById('topup-modal').classList.add('active');
};

document.getElementById('topup-konsol').addEventListener('change', populateTopupPackages);

function populateTopupPackages() {
    const konsol = document.getElementById('topup-konsol').value;
    const selectPaket = document.getElementById('topup-paket');
    
    let currentMinutes = 0;
    if (topupTarget && topupTarget.type === 'member') {
        currentMinutes = konsol === 'PS3' ? (topupTarget.ps3Minutes || 0) : (topupTarget.ps4Minutes || 0);
        document.getElementById('topup-desc').innerText = `Mulai Rental: ${topupTarget.name} (Saldo ${konsol}: ${currentMinutes} Mnt)`;
    }
    
    let defaultOption = '-- Pilih Paket --';
    if (topupTarget && topupTarget.type === 'member' && currentMinutes > 0) {
        defaultOption = '-- Hanya Pakai Saldo Waktu --';
    }
    selectPaket.innerHTML = `<option value="">${defaultOption}</option>`;
    
    packages.filter(p => p.type === konsol).forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.dataset.hours = p.hours;
        opt.dataset.price = p.price;
        opt.innerText = `${p.hours} Jam - ${formatRupiah(p.price)}`;
        selectPaket.appendChild(opt);
    });
}

document.getElementById('btn-cancel-topup').addEventListener('click', () => {
    document.getElementById('topup-modal').classList.remove('active');
    document.getElementById('topup-konsol').disabled = false;
});

document.getElementById('btn-save-topup').addEventListener('click', async () => {
    const paketOpt = document.getElementById('topup-paket').selectedOptions[0];
    const konsol = document.getElementById('topup-konsol').value;
    const paketId = document.getElementById('topup-paket').value;
    
    const currentMinutes = konsol === 'PS3' ? (topupTarget.ps3Minutes || 0) : (topupTarget.ps4Minutes || 0);
    const isHanyaSaldo = (!paketId && topupTarget && topupTarget.type === 'member' && currentMinutes > 0);
    
    if(!paketId && !isHanyaSaldo) return await window.customAlert('Pilih paket terlebih dahulu!');
    
    const hours = isHanyaSaldo ? 0 : parseInt(paketOpt.dataset.hours);
    const price = isHanyaSaldo ? 0 : parseInt(paketOpt.dataset.price);
    const addedMinutes = hours * 60;
    
    const date = moment().format('YYYY-MM-DD');
    const time = moment().format('HH:mm');
    const trxId = generateId();
    
    if(topupTarget.type === 'member') {
        const savedCol = konsol === 'PS3' ? 'saved_minutes_ps3' : 'saved_minutes_ps4';
        const member = await dbGet(`SELECT ${savedCol} FROM members WHERE id = ?`, [topupTarget.id]);
        const memberSaldo = member[savedCol] || 0;
        const totalMinutes = memberSaldo + addedMinutes;
        
        if(totalMinutes === 0) return await window.customAlert('Member tidak memiliki saldo waktu!');

        const notes = isHanyaSaldo ? `${konsol} - Main Saldo (${memberSaldo}m)` : `Rental Member ${konsol} - ${hours} Jam${memberSaldo > 0 ? ' + Saldo' : ''}`;
        
        if(!isHanyaSaldo) {
            await dbRun(`INSERT INTO transactions (id, date, time, customer_name, type, console_type, package_id, amount, status, notes, member_id) 
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [trxId, date, time, topupTarget.name, 'rental', konsol, paketId, price, 'Lunas', notes, topupTarget.id]
            );
        }
        
        await dbRun(`UPDATE members SET ${savedCol} = 0 WHERE id = ?`, [topupTarget.id]);
        
        // Check if there's already an active/paused timer for this member AND same console
        const existingTimerIndex = activeTimers.findIndex(t => t.memberId === topupTarget.id && t.console === konsol && (t.status === 'active' || t.status === 'paused'));
        
        if (existingTimerIndex !== -1) {
            // Accumulate time to existing timer
            activeTimers[existingTimerIndex].remainingSeconds += totalMinutes * 60;
            activeTimers[existingTimerIndex].totalSeconds += totalMinutes * 60;
            if(!isHanyaSaldo) {
                activeTimers[existingTimerIndex].transactionId = trxId;
            }
        } else {
            // Create new timer
            activeTimers.push({
                console: konsol,
                customerName: topupTarget.name,
                remainingSeconds: totalMinutes * 60,
                totalSeconds: totalMinutes * 60,
                status: 'active',
                lastTick: Date.now(),
                memberId: topupTarget.id,
                transactionId: isHanyaSaldo ? null : trxId
            });
        }
        
        saveTimers();
        renderTimers();
        await loadMembers();
        
        // Close modal immediately
        document.getElementById('topup-modal').classList.remove('active');
        document.getElementById('topup-konsol').disabled = false;
        document.getElementById('topup-paket').value = "";
        
        // Switch to Dashboard
        document.querySelectorAll('.sidebar li').forEach(li => li.classList.remove('active'));
        document.querySelector('.sidebar li[data-target="dashboard"]').classList.add('active');
        document.querySelectorAll('.tab-content').forEach(tc => tc.classList.remove('active'));
        document.getElementById('dashboard').classList.add('active');
        document.getElementById('page-title').innerText = 'Dashboard';
        document.getElementById('page-subtitle').innerText = 'Ringkasan aktivitas hari ini.';
        
        if(!isHanyaSaldo) {
            setTimeout(async () => {
                if (await window.customConfirm('Rental Member berhasil dimulai! Apakah Anda ingin mencetak struk pembayaran?')) {
                    printReceipt(trxId);
                }
            }, 100);
        }
    } else if(topupTarget.type === 'timer') {
        const t = activeTimers[topupTarget.id];
        const notes = `Tambah Waktu ${konsol} - ${hours} Jam`;
        await dbRun(`INSERT INTO transactions (id, date, time, customer_name, type, console_type, package_id, amount, status, notes, member_id) 
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [trxId, date, time, t.customerName, 'rental', konsol, paketId, price, 'Lunas', notes, t.memberId || null]
        );
        t.remainingSeconds += (addedMinutes * 60);
        t.totalSeconds += (addedMinutes * 60);
        t.status = 'active'; 
        t.lastTick = Date.now();
        t.transactionId = trxId;
        
        saveTimers();
        renderTimers();
        
        // Close modal immediately
        document.getElementById('topup-modal').classList.remove('active');
        document.getElementById('topup-konsol').disabled = false;
        document.getElementById('topup-paket').value = "";
        
        setTimeout(async () => {
            if (await window.customConfirm('Waktu PS berhasil ditambah! Apakah Anda ingin mencetak struk pembayaran?')) {
                printReceipt(trxId);
            }
        }, 100);
    }
    
    await loadDashboard();
});

// --- DATA LAMA ---
document.getElementById('lama-jenis').addEventListener('change', (e) => {
    if(e.target.value === 'rental') {
        document.getElementById('group-lama-konsol').style.display = 'flex';
    } else {
        document.getElementById('group-lama-konsol').style.display = 'none';
    }
});

document.getElementById('form-data-lama').addEventListener('submit', async (e) => {
    e.preventDefault();
    const jenis = document.getElementById('lama-jenis').value;
    const tanggal = document.getElementById('lama-tanggal').value;
    const jam = '00:00';
    const keterangan = document.getElementById('lama-keterangan').value;
    const konsol = jenis === 'rental' ? document.getElementById('lama-konsol').value : null;
    const harga = document.getElementById('lama-harga').value;
    const trxId = generateId();
    
    await dbRun(`INSERT INTO transactions (id, date, time, type, console_type, amount, status, notes) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [trxId, tanggal, jam, jenis, konsol, harga, 'Lunas', keterangan]
    );
    
    e.target.reset();
    document.getElementById('lama-tanggal').value = moment().format('YYYY-MM-DD');
    await window.customAlert('Data lama berhasil disimpan!');
});

// --- LAPORAN ---
document.getElementById('btn-filter-laporan').addEventListener('click', loadLaporan);

document.getElementById('btn-delete-laporan').addEventListener('click', async () => {
    const checked = document.querySelectorAll('.check-laporan:checked');
    if(checked.length === 0) return await window.customAlert('Pilih data yang ingin dihapus terlebih dahulu.');
    
    if(await window.customConfirm(`Yakin ingin menghapus ${checked.length} data secara permanen?`)) {
        for(let chk of checked) {
            await dbRun(`DELETE FROM transactions WHERE id = ?`, [chk.value]);
            await dbRun(`DELETE FROM fnb_transaction_details WHERE transaction_id = ?`, [chk.value]);
        }
        await loadLaporan();
        await loadFnbToday();
        await window.customAlert('Data berhasil dihapus!');
        document.getElementById('check-all-laporan').checked = false;
    }
});

document.getElementById('check-all-laporan').addEventListener('change', (e) => {
    const isChecked = e.target.checked;
    document.querySelectorAll('.check-laporan').forEach(chk => {
        chk.checked = isChecked;
    });
});

async function loadLaporan() {
    const start = document.getElementById('filter-date-start').value;
    const end = document.getElementById('filter-date-end').value;
    const tbody = document.getElementById('table-laporan');
    tbody.innerHTML = '';
    
    if(!start || !end) return;

    const query = `SELECT * FROM transactions WHERE date >= ? AND date <= ? ORDER BY date DESC, time DESC`;
    const trxs = await dbAll(query, [start, end]);
    
    let sumRental = 0;
    let sumFnb = 0;
    
    if(trxs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;">Tidak ada data pada periode ini</td></tr>`;
    } else {
        trxs.forEach(t => {
            if(t.type === 'rental') sumRental += t.amount;
            if(t.type === 'fnb') sumFnb += t.amount;
            
            let cat = t.type === 'rental' ? `<span class="badge sewa">Rental PS</span>` : `<span class="badge fnb">F&B</span>`;
            let timeFmt = `${moment(t.date).format('DD/MM/YYYY')} <small style="color:var(--text-muted);">${t.time}</small>`;
            
            tbody.innerHTML += `
                <tr>
                    <td><input type="checkbox" class="check-laporan" value="${t.id}"></td>
                    <td>${timeFmt}</td>
                    <td>${cat}</td>
                    <td>${t.notes}</td>
                    <td style="font-weight:600;">${formatRupiah(t.amount)}</td>
                    <td>
                        <div style="display: flex; gap: 8px; align-items: center;">
                            <button class="btn-primary" style="padding: 6px 12px; font-size: 0.9rem; background: var(--secondary); margin: 0;" onclick="window.printReceipt('${t.id}')" title="Cetak Struk">
                                <i class="fa-solid fa-print"></i> Struk
                            </button>
                            <button class="btn-danger" style="padding: 6px 12px; font-size: 0.9rem; margin: 0;" onclick="deleteTransaction('${t.id}')" title="Hapus">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        });
    }
    
    document.getElementById('rep-total-rental').innerText = formatRupiah(sumRental);
    document.getElementById('rep-total-fnb').innerText = formatRupiah(sumFnb);
    document.getElementById('rep-total-all').innerText = formatRupiah(sumRental + sumFnb);
}

// EXPORT EXCEL
document.getElementById('btn-export-excel').addEventListener('click', async () => {
    const start = document.getElementById('filter-date-start').value;
    const end = document.getElementById('filter-date-end').value;
    
    if(!start || !end) return await window.customAlert('Pilih periode tanggal terlebih dahulu');
    
    // Gather data
    const rentalTrxs = await dbAll(`SELECT * FROM transactions WHERE type = 'rental' AND date >= ? AND date <= ? ORDER BY date, time`, [start, end]);
    const fnbTrxs = await dbAll(`SELECT * FROM transactions WHERE type = 'fnb' AND date >= ? AND date <= ? ORDER BY date, time`, [start, end]);
    const timeSaves = await dbAll(`SELECT * FROM time_saves ORDER BY status, date_saved DESC`);
    
    let sumRental = 0;
    rentalTrxs.forEach(t => sumRental += t.amount);
    
    let sumFnb = 0;
    fnbTrxs.forEach(t => sumFnb += t.amount);

    const data = {
        rental: rentalTrxs,
        fnb: fnbTrxs,
        timeSaves: timeSaves,
        rekap: {
            rental_total: sumRental,
            fnb_total: sumFnb,
            grand_total: sumRental + sumFnb
        }
    };
    
    const res = await ipcRenderer.invoke('export-excel', data);
    if(res.success) {
        await window.customAlert(`Laporan Excel berhasil disimpan di:\n${res.result}`);
    } else if(!res.canceled) {
        await window.customAlert('Gagal export: ' + res.error);
    }
});

// EXPORT WORD
document.getElementById('btn-export-doc').addEventListener('click', async () => {
    const start = document.getElementById('filter-date-start').value;
    const end = document.getElementById('filter-date-end').value;
    
    if(!start || !end) return await window.customAlert('Pilih periode tanggal terlebih dahulu');
    
    const rentalTrxs = await dbAll(`SELECT * FROM transactions WHERE type = 'rental' AND date >= ? AND date <= ? ORDER BY date, time`, [start, end]);
    const fnbTrxs = await dbAll(`SELECT * FROM transactions WHERE type = 'fnb' AND date >= ? AND date <= ? ORDER BY date, time`, [start, end]);
    
    let sumRental = 0; rentalTrxs.forEach(t => sumRental += t.amount);
    let sumFnb = 0; fnbTrxs.forEach(t => sumFnb += t.amount);

    const data = {
        start, end,
        rental: rentalTrxs,
        fnb: fnbTrxs,
        rekap: { rental_total: sumRental, fnb_total: sumFnb, grand_total: sumRental + sumFnb }
    };
    
    const res = await ipcRenderer.invoke('export-doc', data);
    if(res.success) {
        await window.customAlert(`Laporan Word berhasil disimpan di:\n${res.result}`);
    } else if(!res.canceled) {
        await window.customAlert('Gagal export: ' + res.error);
    }
});

// --- UNDUH BUKU PANDUAN ---
document.getElementById('btn-download-manual').addEventListener('click', async () => {
    const res = await ipcRenderer.invoke('download-manual');
    if(res.success) {
        await window.customAlert(`Buku Panduan berhasil disimpan di:\n${res.filePath}`);
    } else if(!res.canceled) {
        await window.customAlert('Gagal menyimpan panduan: ' + res.error);
    }
});

// --- BACKUP & RESTORE LOKAL ---
document.getElementById('btn-backup-local').addEventListener('click', async () => {
    const res = await ipcRenderer.invoke('backup-local');
    if(res.success) {
        await window.customAlert(`Backup berhasil disimpan di:\n${res.filePath}`);
    } else if(!res.canceled) {
        await window.customAlert('Gagal backup: ' + res.error);
    }
});

document.getElementById('btn-restore-local').addEventListener('click', async () => {
    const res = await ipcRenderer.invoke('restore-local');
    if(res.success) {
        // App will restart automatically
    } else if(!res.canceled) {
        await window.customAlert('Gagal restore: ' + res.error);
    }
});

// --- PRINT RECEIPT HELPER ---
async function printReceipt(transactionId) {
    return new Promise((resolve) => {
        const modal = document.getElementById('print-note-modal');
        const input = document.getElementById('print-additional-note');
        const btnConfirm = document.getElementById('btn-confirm-print');
        const btnCancel = document.getElementById('btn-cancel-print');
        
        input.value = ''; // Reset input
        modal.classList.add('active');
        
        const cleanup = () => {
            modal.classList.remove('active');
            btnConfirm.removeEventListener('click', onConfirm);
            btnCancel.removeEventListener('click', onCancel);
        };
        
        const onConfirm = async () => {
            const catatan = input.value;
            cleanup();
            
            const res = await ipcRenderer.invoke('print-receipt', transactionId, catatan);
            if (!res.success) {
                await window.customAlert('Gagal mencetak struk: ' + res.error);
            }
            resolve(true);
        };
        
        const onCancel = () => {
            cleanup();
            resolve(false);
        };
        
        btnConfirm.addEventListener('click', onConfirm);
        btnCancel.addEventListener('click', onCancel);
    });
}
window.printReceipt = printReceipt;
