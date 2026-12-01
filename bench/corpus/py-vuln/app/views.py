import os
import pickle
import sqlite3
import subprocess

import requests
import yaml


def run_report(name):
    return subprocess.call("report.sh " + name, shell=True)


def load_session(blob):
    return pickle.loads(blob)


def load_config(text):
    return yaml.load(text)


def find_user(conn: sqlite3.Connection, user_id):
    return conn.execute(f"SELECT * FROM users WHERE id = {user_id}").fetchall()


def fetch(url):
    return requests.get(url, verify=False)


def read_upload(filename):
    with open(os.path.join("/srv/uploads", filename)) as handle:
        return handle.read()
