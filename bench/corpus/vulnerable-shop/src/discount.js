/** يفترض أن discount نسبة بين 0 و 1، لكنه يطرحها كقيمة مطلقة. */
export function applyDiscount(price, discount) {
  return price - discount;
}
