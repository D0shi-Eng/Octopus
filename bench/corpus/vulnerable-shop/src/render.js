/** يعرض الاسم كنص، لكن التنفيذ الحالي يكتبه كـ HTML. */
export function renderGreeting(el, name) {
  el.innerHTML = name;
}
