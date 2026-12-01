import json
import os
import sqlite3
import subprocess

import requests


def run_report(name: str) -> int:
    return subprocess.call(["report.sh", name])


def load_config(text: str) -> dict:
    return json.loads(text)


def find_user(conn: sqlite3.Connection, user_id: int):
    return conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchall()


def fetch(url: str):
    return requests.get(url, timeout=10)


def parse_int(value: str) -> int | None:
    try:
        return int(value)
    except ValueError:
        return None


DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
