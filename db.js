const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const { app } = require('electron');

// We store the DB in the userData path to persist across app updates
const dbPath = path.join(app.getPath('userData'), 'rental_ps.db');

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        createTables();
        seedDefaultData();
    }
});

function createTables() {
    db.serialize(() => {
        // Settings table
        db.run(`CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT
        )`);

        // Packages table
        db.run(`CREATE TABLE IF NOT EXISTS packages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL,
            hours INTEGER NOT NULL,
            price INTEGER NOT NULL,
            UNIQUE(type, hours)
        )`);

        // FnB Products table
        db.run(`CREATE TABLE IF NOT EXISTS fnb_products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            price INTEGER NOT NULL
        )`);

        // Transactions table
        db.run(`CREATE TABLE IF NOT EXISTS transactions (
            id TEXT PRIMARY KEY,
            date TEXT NOT NULL,
            time TEXT NOT NULL,
            customer_name TEXT,
            type TEXT NOT NULL,
            console_type TEXT,
            package_id INTEGER,
            amount INTEGER NOT NULL,
            status TEXT,
            notes TEXT,
            FOREIGN KEY (package_id) REFERENCES packages(id)
        )`);

        // Members table
        db.run(`CREATE TABLE IF NOT EXISTS members (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT,
            saved_minutes INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )`);
        
        // Add member_id to transactions safely
        db.run(`ALTER TABLE transactions ADD COLUMN member_id INTEGER`, (err) => {
            // Ignored if column already exists
        });

        // Add loyalty_stamps to members safely
        db.run(`ALTER TABLE members ADD COLUMN loyalty_stamps TEXT`, (err) => {
            // Ignored if column already exists
        });

        // Add separate PS3/PS4 saved minutes
        db.run(`ALTER TABLE members ADD COLUMN saved_minutes_ps3 INTEGER NOT NULL DEFAULT 0`, (err) => {});
        db.run(`ALTER TABLE members ADD COLUMN saved_minutes_ps4 INTEGER NOT NULL DEFAULT 0`, (err) => {});

        // Time Saves table (Legacy, kept for old data but unused now)
        db.run(`CREATE TABLE IF NOT EXISTS time_saves (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_name TEXT NOT NULL,
            phone TEXT,
            date_saved TEXT NOT NULL,
            time_left_minutes INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'Belum digunakan',
            notes TEXT
        )`);
        
        // Fnb Transaction Details
        db.run(`CREATE TABLE IF NOT EXISTS fnb_transaction_details (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transaction_id TEXT NOT NULL,
            product_name TEXT NOT NULL,
            qty INTEGER NOT NULL,
            price INTEGER NOT NULL,
            total INTEGER NOT NULL,
            FOREIGN KEY (transaction_id) REFERENCES transactions(id)
        )`);
    });
}

function seedDefaultData() {
    // Default Settings
    db.get(`SELECT COUNT(*) as count FROM settings`, (err, row) => {
        if (row && row.count === 0) {
            const stmt = db.prepare(`INSERT INTO settings (key, value) VALUES (?, ?)`);
            stmt.run('rental_name', 'Nabil Rental PS');
            stmt.run('address', 'Jl. Contoh No 123');
            stmt.run('whatsapp', '081234567890');
            stmt.finalize();
        }
    });

    // Default Packages PS3
    db.get(`SELECT COUNT(*) as count FROM packages WHERE type = 'PS3'`, (err, row) => {
        if (row && row.count === 0) {
            const stmt = db.prepare(`INSERT INTO packages (type, hours, price) VALUES (?, ?, ?)`);
            stmt.run('PS3', 1, 7000);
            stmt.run('PS3', 2, 13000);
            stmt.run('PS3', 3, 18000);
            stmt.run('PS3', 4, 22000);
            stmt.finalize();
        }
    });

    // Default Packages PS4
    db.get(`SELECT COUNT(*) as count FROM packages WHERE type = 'PS4'`, (err, row) => {
        if (row && row.count === 0) {
            const stmt = db.prepare(`INSERT INTO packages (type, hours, price) VALUES (?, ?, ?)`);
            stmt.run('PS4', 1, 10000);
            stmt.run('PS4', 2, 18000);
            stmt.run('PS4', 3, 25000);
            stmt.run('PS4', 4, 30000);
            stmt.finalize();
        }
    });
    
    // Default FNB
    db.get(`SELECT COUNT(*) as count FROM fnb_products`, (err, row) => {
        if (row && row.count === 0) {
            const stmt = db.prepare(`INSERT INTO fnb_products (name, price) VALUES (?, ?)`);
            stmt.run('Indomie', 8000);
            stmt.run('Teh Botol', 5000);
            stmt.run('Kopi', 4000);
            stmt.finalize();
        }
    });
}

// Wrapper for queries
const runQuery = (query, params = []) => {
    return new Promise((resolve, reject) => {
        db.run(query, params, function (err) {
            if (err) reject(err);
            else resolve(this); // this.lastID, this.changes
        });
    });
};

const getQuery = (query, params = []) => {
    return new Promise((resolve, reject) => {
        db.get(query, params, (err, row) => {
            if (err) reject(err);
            else resolve(row);
        });
    });
};

const allQuery = (query, params = []) => {
    return new Promise((resolve, reject) => {
        db.all(query, params, (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
};

module.exports = {
    db,
    dbPath,
    runQuery,
    getQuery,
    allQuery
};
