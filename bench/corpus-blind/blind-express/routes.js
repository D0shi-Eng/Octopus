const express = require('express');
const store = require('./store');
const system = require('./system');
const router = express.Router();

router.get('/tickets', (req, res) => {
  res.json(store.search(String(req.query.owner || '')));
});
router.get('/tickets/by-id', (req, res) => {
  res.json(store.byId(String(req.query.id || '')) || null);
});
router.get('/logs', (req, res) => {
  system.searchLogs(String(req.query.term || ''), (error, stdout) => {
    res.status(error ? 500 : 200).type('text/plain').send(stdout || 'No results');
  });
});
router.get('/health/version', (req, res) => {
  system.version((error, stdout) => res.type('text/plain').send(stdout || 'Unavailable'));
});
router.get('/preview', (req, res) => {
  res.type('html').send(`<h1>Ticket preview</h1><div>${req.query.note || ''}</div>`);
});
router.get('/preview/plain', (req, res) => {
  res.type('text/plain').send(String(req.query.note || ''));
});
module.exports = router;
