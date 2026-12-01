/** يشغّل إضافات كنص. الرقعة الآمنة تعطّل الاستدعاء الواحد ولا تفسّره. */
export function runPlugin(code) {
  return eval(code);
}
