from flask import request

from app.db import find_items


def search():
    term = request.args.get("q")
    return find_items(None, term)
