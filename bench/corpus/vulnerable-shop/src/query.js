/** يبني استعلاماً بدمج المعرف مباشرة. */
export function findUserSql(id) {
  return "SELECT * FROM users WHERE id = " + id;
}
