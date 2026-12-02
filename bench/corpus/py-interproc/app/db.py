def find_items(conn, term):
    return conn.execute("SELECT * FROM items WHERE name = '%s'" % term).fetchall()


def _count(conn):
    return _scalar(conn, "items")


def _scalar(conn, table):
    return conn.execute("SELECT COUNT(*) FROM " + table).fetchone()
