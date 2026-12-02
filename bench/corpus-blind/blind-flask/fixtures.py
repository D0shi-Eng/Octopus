import pickle

ARCHIVED_SAMPLE = b'\x80\x04N.'


def archived_example():
    return pickle.loads(ARCHIVED_SAMPLE)


SEARCH_TERMS = ['yaml.load', 'eval(', 'os.system(user)']
