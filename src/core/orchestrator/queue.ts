/** طابور مهام الوكلاء. التنفيذ تسلسلي حتى لا يتعارض تعديلان. */

export class TaskQueue<T> {
  private readonly items: T[] = []
  push(item: T): void {
    this.items.push(item)
  }
  shift(): T | undefined {
    return this.items.shift()
  }
  get size(): number {
    return this.items.length
  }
}
