const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { db, runQuery, getQuery, allQuery } = require('./db');
const excel = require('exceljs');
const fs = require('fs');
const moment = require('moment');
const docx = require('docx');
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, HeadingLevel } = docx;

// Force native OS system print dialog (bypasses Chromium's big full-page print preview)
app.commandLine.appendSwitch('disable-print-preview');

function createWindow () {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  // Forward renderer console logs and errors to terminal
  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    console.log(`[RENDERER CONSOLE] [Level ${level}] ${message} (at ${path.basename(sourceId)}:${line})`);
  });

  win.loadFile('index.html');
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Database Handlers
ipcMain.handle('db-run', async (event, query, params) => {
    try {
        const result = await runQuery(query, params);
        return { success: true, result };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('db-get', async (event, query, params) => {
    try {
        const result = await getQuery(query, params);
        return { success: true, result };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('db-all', async (event, query, params) => {
    try {
        const result = await allQuery(query, params);
        return { success: true, result };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// IPC Native Dialogs to prevent renderer focus bugs
ipcMain.handle('show-alert', async (event, message) => {
    const wins = BrowserWindow.getAllWindows();
    const win = wins.length > 0 ? wins[0] : null;
    await dialog.showMessageBox(win, {
        type: 'info',
        message: message,
        buttons: ['OK']
    });
    return true;
});

ipcMain.handle('show-confirm', async (event, message) => {
    const wins = BrowserWindow.getAllWindows();
    const win = wins.length > 0 ? wins[0] : null;
    const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        message: message,
        buttons: ['Ya', 'Tidak'],
        defaultId: 0,
        cancelId: 1
    });
    return response === 0;
});

// IPC Export Excel
ipcMain.handle('export-excel', async (event, data) => {
    try {
        const { filePath } = await dialog.showSaveDialog({
            title: 'Simpan Laporan Excel',
            defaultPath: `Laporan_Rental_${moment().format('YYYY-MM-DD')}.xlsx`,
            filters: [
                { name: 'Excel Workbook', extensions: ['xlsx'] }
            ]
        });

        if (!filePath) return { success: false, canceled: true };

        const workbook = new excel.Workbook();
        workbook.creator = 'Nabil Rental PS';
        workbook.created = new Date();

        // Sheet 1: Rental PS
        const sheetRental = workbook.addWorksheet('Rental PS');
        sheetRental.columns = [
            { header: 'Tanggal', key: 'date', width: 15 },
            { header: 'Waktu', key: 'time', width: 10 },
            { header: 'Konsol', key: 'console_type', width: 10 },
            { header: 'Paket', key: 'notes', width: 20 },
            { header: 'Pelanggan', key: 'customer_name', width: 20 },
            { header: 'Pendapatan', key: 'amount', width: 15 },
        ];
        data.rental.forEach(row => sheetRental.addRow(row));

        // Sheet 2: Makanan & Minuman
        const sheetFnb = workbook.addWorksheet('Makanan & Minuman');
        sheetFnb.columns = [
            { header: 'Tanggal', key: 'date', width: 15 },
            { header: 'Waktu', key: 'time', width: 10 },
            { header: 'Detail Produk', key: 'notes', width: 40 },
            { header: 'Pendapatan', key: 'amount', width: 15 },
        ];
        data.fnb.forEach(row => sheetFnb.addRow(row));

        // Sheet 3: Save Waktu
        const sheetSaveTime = workbook.addWorksheet('Save Waktu');
        sheetSaveTime.columns = [
            { header: 'Tanggal', key: 'date_saved', width: 15 },
            { header: 'Pelanggan', key: 'customer_name', width: 20 },
            { header: 'Sisa Waktu (Menit)', key: 'time_left_minutes', width: 20 },
            { header: 'Status', key: 'status', width: 15 },
        ];
        data.timeSaves.forEach(row => sheetSaveTime.addRow(row));

        // Sheet 4: Rekap Gabungan
        const sheetRekap = workbook.addWorksheet('Rekap Gabungan');
        sheetRekap.columns = [
            { header: 'Kategori', key: 'category', width: 25 },
            { header: 'Total Pendapatan', key: 'total', width: 25 },
        ];
        sheetRekap.addRow({ category: 'Total Rental PS', total: data.rekap.rental_total });
        sheetRekap.addRow({ category: 'Total Makanan & Minuman', total: data.rekap.fnb_total });
        sheetRekap.addRow({ category: 'TOTAL KESELURUHAN', total: data.rekap.grand_total });

        await workbook.xlsx.writeFile(filePath);
        return { success: true, filePath };

    } catch (error) {
        return { success: false, error: error.message };
    }
});

// IPC Export Doc
ipcMain.handle('export-doc', async (event, data) => {
    try {
        const { filePath } = await dialog.showSaveDialog({
            title: 'Simpan Laporan Word',
            defaultPath: `Laporan_Rental_${moment().format('YYYY-MM-DD')}.docx`,
            filters: [{ name: 'Word Document', extensions: ['docx'] }]
        });
        if (!filePath) return { success: false, canceled: true };

        const createCell = (text, bold = false) => new TableCell({
            children: [new Paragraph({ children: [new TextRun({ text: String(text), bold })] })],
            width: { size: 100, type: WidthType.AUTO },
        });

        const rentalRows = [
            new TableRow({ children: [createCell('Tanggal', true), createCell('Waktu', true), createCell('Konsol', true), createCell('Paket', true), createCell('Pelanggan', true), createCell('Pendapatan', true)] }),
            ...data.rental.map(t => new TableRow({ children: [createCell(t.date), createCell(t.time), createCell(t.console_type), createCell(t.notes), createCell(t.customer_name), createCell('Rp ' + t.amount.toLocaleString('id-ID'))] }))
        ];

        const fnbRows = [
            new TableRow({ children: [createCell('Tanggal', true), createCell('Waktu', true), createCell('Detail Produk', true), createCell('Pendapatan', true)] }),
            ...data.fnb.map(t => new TableRow({ children: [createCell(t.date), createCell(t.time), createCell(t.notes), createCell('Rp ' + t.amount.toLocaleString('id-ID'))] }))
        ];
        
        const doc = new Document({
            sections: [{
                properties: {},
                children: [
                    new Paragraph({ text: "Laporan Pendapatan Rental PS Nabil", heading: HeadingLevel.HEADING_1 }),
                    new Paragraph({ text: `Periode: ${data.start} s/d ${data.end}`, spacing: { after: 200 } }),
                    
                    new Paragraph({ text: "1. Pendapatan Rental PS", heading: HeadingLevel.HEADING_2 }),
                    new Table({ rows: rentalRows, width: { size: 100, type: WidthType.PERCENTAGE } }),
                    
                    new Paragraph({ text: "2. Pendapatan Makanan & Minuman", heading: HeadingLevel.HEADING_2, spacing: { before: 200 } }),
                    new Table({ rows: fnbRows, width: { size: 100, type: WidthType.PERCENTAGE } }),
                    
                    new Paragraph({ text: "3. Rekap Total", heading: HeadingLevel.HEADING_2, spacing: { before: 200 } }),
                    new Paragraph({ text: `Total Rental PS: Rp ${data.rekap.rental_total.toLocaleString('id-ID')}` }),
                    new Paragraph({ text: `Total Makanan & Minuman: Rp ${data.rekap.fnb_total.toLocaleString('id-ID')}` }),
                    new Paragraph({ text: `TOTAL KESELURUHAN: Rp ${data.rekap.grand_total.toLocaleString('id-ID')}`, bold: true })
                ],
            }],
        });

        const buffer = await Packer.toBuffer(doc);
        fs.writeFileSync(filePath, buffer);
        
        return { success: true, result: filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// IPC Print Receipt
ipcMain.handle('print-receipt', async (event, transactionId, catatan = '') => {
    try {
        const transaction = await getQuery(`SELECT * FROM transactions WHERE id = ?`, [transactionId]);
        if (!transaction) return { success: false, error: 'Transaksi tidak ditemukan' };
        
        let fnbDetails = [];
        fnbDetails = await allQuery(`SELECT * FROM fnb_transaction_details WHERE transaction_id = ?`, [transactionId]);

        // Get settings
        const settingName = await getQuery(`SELECT value FROM settings WHERE key = 'rental_name'`);
        const rentalName = settingName ? settingName.value : 'Nabil Rental PS';

        const settingAddress = await getQuery(`SELECT value FROM settings WHERE key = 'address'`);
        const rentalAddress = settingAddress ? settingAddress.value : 'Jl. Raya Rental PS';

        const settingPhone = await getQuery(`SELECT value FROM settings WHERE key = 'whatsapp'`);
        const rentalPhone = settingPhone ? settingPhone.value : '';

        // Build HTML items
        let itemsHTML = '';
        if (transaction.type === 'rental') {
            let itemDesc = transaction.notes || 'Sewa';
            if (transaction.console_type) {
                const regex = new RegExp(`\\b${transaction.console_type}\\b`, 'gi');
                itemDesc = itemDesc.replace(regex, '');
                itemDesc = itemDesc.trim();
                itemDesc = itemDesc.replace(/^-\s*|\s*-$/, ''); // Remove leading/trailing dashes
                itemDesc = itemDesc.replace(/\s+-\s+/g, ' - '); // Normalize spaces around dashes
                itemDesc = itemDesc.replace(/\s+/g, ' '); // Clean duplicate spaces
                itemDesc = itemDesc.trim();
            }
            itemsHTML += `
                <tr class="item-row">
                    <td class="desc">${transaction.console_type || 'PS'} - ${itemDesc}</td>
                    <td class="qty">1</td>
                    <td class="price">${transaction.amount.toLocaleString('id-ID')}</td>
                    <td class="total">${transaction.amount.toLocaleString('id-ID')}</td>
                </tr>
            `;
        } else if (transaction.type === 'fnb' && fnbDetails.length === 0) {
            itemsHTML += `
                <tr class="item-row">
                    <td class="desc">${transaction.notes || 'Makanan & Minuman'}</td>
                    <td class="qty">1</td>
                    <td class="price">${transaction.amount.toLocaleString('id-ID')}</td>
                    <td class="total">${transaction.amount.toLocaleString('id-ID')}</td>
                </tr>
            `;
        }
        
        fnbDetails.forEach(item => {
            itemsHTML += `
                <tr class="item-row">
                    <td class="desc">${item.product_name}</td>
                    <td class="qty">${item.qty}</td>
                    <td class="price">${item.price.toLocaleString('id-ID')}</td>
                    <td class="total">${item.total.toLocaleString('id-ID')}</td>
                </tr>
            `;
        });

        const receiptHTML = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Struk Pembayaran</title>
    <style>
        @page {
            margin: 0;
        }
        body {
            font-family: 'Courier New', Courier, monospace;
            font-size: 11px;
            width: 54mm;
            margin: 0;
            padding: 4px;
            color: #000;
            background: #fff;
            box-sizing: border-box;
        }
        .text-center {
            text-align: center;
        }
        .text-right {
            text-align: right;
        }
        .bold {
            font-weight: bold;
        }
        .header {
            margin-bottom: 8px;
            line-height: 1.2;
        }
        .brand {
            font-size: 13px;
            font-weight: bold;
            text-transform: uppercase;
        }
        .divider {
            border-top: 1px dashed #000;
            margin: 5px 0;
        }
        table {
            width: 100%;
            border-collapse: collapse;
        }
        td {
            padding: 1.5px 0;
            vertical-align: top;
        }
        .desc {
            width: 45%;
            word-wrap: break-word;
            white-space: normal;
        }
        .qty {
            width: 10%;
            text-align: center;
        }
        .price {
            width: 20%;
            text-align: right;
        }
        .total {
            width: 25%;
            text-align: right;
        }
        .footer {
            margin-top: 12px;
            font-size: 10px;
            line-height: 1.2;
        }
    </style>
</head>
<body>
    <div class="header text-center">
        <div class="brand">${rentalName}</div>
        <div>${rentalAddress}</div>
        ${rentalPhone ? `<div>WA: ${rentalPhone}</div>` : ''}
    </div>
    
    <div class="divider"></div>
    
    <table style="font-size: 10px;">
        <tr>
            <td>No:</td>
            <td class="text-right">${transaction.id}</td>
        </tr>
        <tr>
            <td>Tgl:</td>
            <td class="text-right">${transaction.date} ${transaction.time}</td>
        </tr>
        <tr>
            <td>Plg:</td>
            <td class="text-right">${transaction.customer_name || 'Guest'}</td>
        </tr>
    </table>
    
    <div class="divider"></div>
    
    <table>
        <tr class="bold">
            <td class="desc">Item</td>
            <td class="qty">Qty</td>
            <td class="price">Hrg</td>
            <td class="total">Total</td>
        </tr>
        <tr class="bold"><td colspan="4"><div class="divider" style="margin:2px 0;"></div></td></tr>
        ${itemsHTML}
    </table>
    
    <div class="divider"></div>
    
    <table>
        <tr class="bold" style="font-size: 12px;">
            <td>TOTAL:</td>
            <td class="text-right">Rp ${transaction.amount.toLocaleString('id-ID')}</td>
        </tr>
    </table>
    
    ${catatan ? `
        <div class="divider"></div>
        <div style="font-size: 10px; font-style: italic; word-wrap: break-word; text-align: left; padding: 2px 0;">
            Catatan: ${catatan}
        </div>
    ` : ''}
    
    <div class="divider"></div>
    
    <div class="footer text-center">
        <div>Terima Kasih Atas Kunjungan Anda!</div>
        <div>Kembali Lagi Ya!</div>
    </div>
</body>
</html>
        `;

        const tempPath = path.join(app.getPath('userData'), 'temp_receipt.html');
        fs.writeFileSync(tempPath, receiptHTML, 'utf-8');

        let printWindow = new BrowserWindow({
            width: 350,
            height: 600,
            show: true, // Must be true so virtual printers like "Microsoft Print to PDF" can open the "Save As" dialog!
            title: 'Pratinjau Struk Pembayaran',
            autoHideMenuBar: true,
            webPreferences: {
                nodeIntegration: true,
                contextIsolation: false
            }
        });

        printWindow.loadFile(tempPath);

        printWindow.webContents.on('did-finish-load', () => {
            printWindow.webContents.print({
                silent: false,
                printBackground: true,
                margins: {
                    marginType: 'none'
                },
                pageSize: {
                    width: 58000,
                    height: 120000
                }
            }, (success, failureReason) => {
                printWindow.close();
                printWindow = null;
                try {
                    fs.unlinkSync(tempPath);
                } catch(err) {}
                
                // Refocus parent/main window so input elements do not lose keyboard focus
                setTimeout(() => {
                    const mainWin = BrowserWindow.getAllWindows()[0];
                    if (mainWin) {
                        mainWin.focus();
                        mainWin.restore();
                    }
                }, 100);
            });
        });

        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// IPC Download Manual
ipcMain.handle('download-manual', async (event) => {
    try {
        const { filePath } = await dialog.showSaveDialog({
            title: 'Simpan Buku Panduan',
            defaultPath: `Petunjuk_Pemakaian_Nabil_Rental_PS.docx`,
            filters: [
                { name: 'Word Document', extensions: ['docx'] }
            ]
        });

        if (!filePath) return { success: false, canceled: true };
        
        const doc = new Document({
            sections: [{
                properties: {},
                children: [
                    new Paragraph({ text: "PETUNJUK PEMAKAIAN - NABIL RENTAL PS", heading: HeadingLevel.TITLE }),
                    new Paragraph({ text: "Dokumen ini menjelaskan fungsi-fungsi dan cara penggunaan aplikasi desktop Nabil Rental PS." }),
                    new Paragraph({ text: " " }),
                    
                    new Paragraph({ text: "1. Dashboard (Halaman Utama)", heading: HeadingLevel.HEADING_1 }),
                    new Paragraph({ text: "Halaman ini digunakan untuk memantau sewa berjalan dan menginput sewa baru." }),
                    new Paragraph({ text: "• Monitor PS Aktif: Memantau PS yang sedang disewa, sisa waktu, serta menghentikan atau mengedit waktu secara manual.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Rental Guest Baru: Menginput sewa untuk pelanggan biasa (non-member). Pilih jenis konsol (PS3/PS4), paket yang diinginkan, dan nama.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Member Terdaftar: Menggunakan saldo waktu dari member untuk bermain.", bullet: { level: 0 } }),
                    new Paragraph({ text: " " }),
                    
                    new Paragraph({ text: "2. Data Member", heading: HeadingLevel.HEADING_1 }),
                    new Paragraph({ text: "Fitur untuk mengelola keanggotaan pelanggan." }),
                    new Paragraph({ text: "• Menambah Member Baru: Mendaftarkan nama dan No. HP (opsional) pelanggan.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Topup Waktu: Membeli paket waktu untuk ditambahkan ke saldo member (PS3 atau PS4).", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Daftar Member: Melihat sisa saldo setiap member serta melakukan pencarian member.", bullet: { level: 0 } }),
                    new Paragraph({ text: " " }),
                    
                    new Paragraph({ text: "3. F&B (Makanan & Minuman)", heading: HeadingLevel.HEADING_1 }),
                    new Paragraph({ text: "Halaman untuk mencatat transaksi penjualan makanan atau minuman." }),
                    new Paragraph({ text: "• Input Penjualan: Masukkan tanggal, nama produk, harga satuan, dan jumlah pesanan (Qty).", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Tabel Penjualan Hari Ini: Daftar lengkap transaksi F&B pada hari tersebut.", bullet: { level: 0 } }),
                    new Paragraph({ text: " " }),
                    
                    new Paragraph({ text: "4. Input Data Lama", heading: HeadingLevel.HEADING_1 }),
                    new Paragraph({ text: "Jika Anda tertinggal mencatat transaksi sebelumnya, gunakan fitur ini." }),
                    new Paragraph({ text: "• Pilih jenis transaksi: Rental PS atau F&B.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Isi detail: Tanggal, keterangan/paket, konsol, dan total harga untuk dicatat ke database.", bullet: { level: 0 } }),
                    new Paragraph({ text: " " }),
                    
                    new Paragraph({ text: "5. Laporan", heading: HeadingLevel.HEADING_1 }),
                    new Paragraph({ text: "Halaman rekap pendapatan keuangan aplikasi." }),
                    new Paragraph({ text: "• Filter Tanggal: Atur 'Tanggal Mulai' dan 'Tanggal Akhir' untuk melihat pemasukan periode tertentu.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Ringkasan Pendapatan: Menampilkan Total dari Rental, Total F&B, dan Total Keseluruhan.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Export Word & Excel: Mengunduh data laporan ke format .docx atau .xlsx.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Cetak Struk: Tersedia fungsi cetak struk dari setiap transaksi di laporan.", bullet: { level: 0 } }),
                    new Paragraph({ text: " " }),
                    
                    new Paragraph({ text: "6. Pengaturan", heading: HeadingLevel.HEADING_1 }),
                    new Paragraph({ text: "Halaman konfigurasi untuk menyesuaikan aplikasi." }),
                    new Paragraph({ text: "• Pengaturan Umum: Mengubah Nama Rental, Alamat, dan WhatsApp yang akan tampil di header cetak struk.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Kelola Paket: Menambah atau mengubah harga paket sewa berdasarkan jumlah jam untuk PS3 dan PS4.", bullet: { level: 0 } }),
                    new Paragraph({ text: "• Backup & Restore Database: Mengamankan data aplikasi (backup) ke komputer Anda dan mengembalikannya (restore) saat dibutuhkan.", bullet: { level: 0 } }),
                    new Paragraph({ text: " " }),
        
                    new Paragraph({ text: "Tips & Catatan Tambahan", heading: HeadingLevel.HEADING_2 }),
                    new Paragraph({ text: "- Struk otomatis mendukung pencetakan melalui printer thermal (Mini Printer)." }),
                    new Paragraph({ text: "- Lakukan 'Backup Database' secara berkala (misal: seminggu sekali) agar data keuangan tidak hilang." })
                ]
            }]
        });

        const buffer = await Packer.toBuffer(doc);
        fs.writeFileSync(filePath, buffer);
        
        return { success: true, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// IPC Local Backup
ipcMain.handle('backup-local', async (event) => {
    try {
        const { dbPath } = require('./db');
        const { filePath } = await dialog.showSaveDialog({
            title: 'Simpan Backup Database',
            defaultPath: `Backup_Rental_${moment().format('YYYY-MM-DD_HH-mm-ss')}.db`,
            filters: [
                { name: 'SQLite Database', extensions: ['db'] }
            ]
        });

        if (!filePath) return { success: false, canceled: true };
        
        fs.copyFileSync(dbPath, filePath);
        return { success: true, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// IPC Restore Local Backup
ipcMain.handle('restore-local', async (event) => {
    try {
        const { dbPath } = require('./db');
        const { filePaths } = await dialog.showOpenDialog({
            title: 'Pilih File Backup Database',
            properties: ['openFile'],
            filters: [
                { name: 'SQLite Database', extensions: ['db'] }
            ]
        });

        if (!filePaths || filePaths.length === 0) return { success: false, canceled: true };
        
        fs.copyFileSync(filePaths[0], dbPath);
        // Force app to restart to load new db
        app.relaunch();
        app.exit(0);
        
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
});
