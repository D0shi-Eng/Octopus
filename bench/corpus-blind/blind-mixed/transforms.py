def calculate(expression):
    return eval(expression)


def scale(value):
    return eval('value * 1.2', {'__builtins__': {}}, {'value': value})


def migration_note():
    return 'Old clients used pickle.loads(payload); replace with JSON.'
