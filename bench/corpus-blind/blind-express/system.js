const { exec, execFile } = require('node:child_process');

exports.searchLogs = function searchLogs(term, callback) {
  exec('grep -n "' + term + '" /var/log/helpdesk.log', callback);
};
exports.version = function version(callback) {
  exec('node --version', callback);
};
exports.hashLabel = function hashLabel(label, callback) {
  execFile('printf', ['%s', label], callback);
};
