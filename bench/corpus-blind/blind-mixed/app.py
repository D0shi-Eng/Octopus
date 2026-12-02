from flask import Flask, jsonify, request
from transforms import calculate, scale
from config import EXPORT_ACCESS_KEY

app = Flask(__name__)
app.config['EXPORT_ACCESS_KEY'] = EXPORT_ACCESS_KEY


@app.post('/calculate')
def calculate_route():
    return jsonify({'result': calculate(request.get_json()['expression'])})


@app.post('/scale')
def scale_route():
    data = request.get_json()
    return jsonify({'result': scale(float(data['value']))})


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=4105)
