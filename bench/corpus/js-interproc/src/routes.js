import { findUser } from './repo.js'

export function handler(req, res) {
  const id = req.query.id
  res.send(findUser(id))
}

export function health() {
  return lookupInternal('status')
}

function lookupInternal(name) {
  return "SELECT value FROM settings WHERE name = '" + name + "'"
}
