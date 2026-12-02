from pathlib import Path
import pickle
import yaml

REPORTS = Path(__file__).resolve().parent / 'reports'
GUIDES = {'intro': b'Welcome to the report desk', 'billing': b'Contact accounts'}


def read_report(name):
    return (REPORTS / name).read_bytes()


def restore_session(payload):
    return pickle.loads(payload)


def parse_settings(text):
    return yaml.load(text, Loader=yaml.UnsafeLoader)


def check_settings(text):
    return yaml.safe_load(text)


def read_guide(topic):
    return GUIDES[topic] if topic in GUIDES else b'Unknown guide'
