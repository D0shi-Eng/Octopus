import https from "node:https";

/** يعطّل التحقق من الشهادة. */
export function insecureAgent() {
  return new https.Agent({ rejectUnauthorized: false });
}
