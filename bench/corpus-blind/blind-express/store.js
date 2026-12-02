const Database = require('better-sqlite3');
const db = new Database(':memory:');
db.exec('CREATE TABLE tickets (id INTEGER PRIMARY KEY, owner TEXT, subject TEXT)');
db.prepare('INSERT INTO tickets VALUES (?, ?, ?)').run(1, 'mira', 'Printer offline');
db.prepare('INSERT INTO tickets VALUES (?, ?, ?)').run(2, 'admin', 'Internal renewal');

exports.search = function search(owner) {
  return db.prepare("SELECT * FROM tickets WHERE owner = '" + owner + "'").all();
};
exports.byId = function byId(id) {
  return db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
};
