/** Safe data access: parameterized queries, escaped output, strict TLS. */
import https from "node:https";

export function findUser(db, id) {
  return db.query("SELECT name FROM users WHERE id = ?", [id]);
}

export function renderName(el, name) {
  el.textContent = name;
}

export function strictAgent() {
  return new https.Agent({ rejectUnauthorized: true });
}

export function parseConfig(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    console.error("invalid config", error);
    return null;
  }
}

export function total(items) {
  let sum = 0;
  for (const item of items) sum += item.price;
  return sum;
}

// Never call eval( on user input; this comment must not be flagged as code.
export const apiKey = process.env.API_KEY;
