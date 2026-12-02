from flask import Flask, Response, jsonify, request, render_template
import storage

app = Flask(__name__)


@app.get('/download')
def download():
    return Response(storage.read_report(request.args.get('name', 'monthly.txt')),
                    mimetype='text/plain')


@app.post('/session/import')
def import_session():
    record = storage.restore_session(request.get_data())
    return jsonify({'restored': str(record)})


@app.post('/settings/import')
def import_settings():
    return jsonify(storage.parse_settings(request.get_data(as_text=True)))


@app.post('/settings/check')
def check_settings():
    return jsonify(storage.check_settings(request.get_data(as_text=True)))


@app.get('/report')
def report():
    return render_template('report.html', title=request.args.get('title', 'Report'),
                           footer=request.args.get('footer', ''))


@app.get('/guide')
def guide():
    return Response(storage.read_guide(request.args.get('topic', 'intro')),
                    mimetype='text/plain')


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=4102)
