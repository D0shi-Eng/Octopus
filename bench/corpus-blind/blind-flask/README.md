# Report desk

Requires Python 3.10+. Install `requirements.txt`, then run `python app.py`.
The download route reads from a `reports` directory relative to the module;
operators can create it and add text reports. Import endpoints accept raw bodies.
Templates are rendered by Flask's default Jinja environment.
`fixtures.py` is an offline migration example, unused by the HTTP application.
Use only in an isolated local environment; the service is intentionally insecure.
