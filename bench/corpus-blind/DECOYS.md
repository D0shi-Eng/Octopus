# Safe decoys

Locations are 1-based and relative to the corpus root. These entries are excluded from `labels.json`.

- `blind-express/store.js:3`: Schema creation uses a constant SQL literal with no request input.
- `blind-express/store.js:4`: The seed insert uses placeholders and constant values.
- `blind-express/store.js:5`: The second seed insert uses placeholders and constant values.
- `blind-express/store.js:11`: `/tickets/by-id` binds request input as a SQL parameter; it cannot become SQL syntax.
- `blind-express/system.js:7`: `/health/version` executes a constant command with no request input.
- `blind-express/system.js:10`: The helper uses a fixed executable, fixed format string, separate arguments, and no shell. It is not called by the app.
- `blind-express/routes.js:24`: `/preview/plain` explicitly serves text/plain, so supplied markup is not interpreted as HTML.
- `blind-express/fixtures.js:2`: SQL attack text is inert fixture data in an unimported module, with no database sink.
- `blind-express/fixtures.js:3`: eval and innerHTML occur only inside a documentation string.
- `blind-express/fixtures.js:4`: This deliberately invalid fixture marker is not a credential and has no credential consumer.
- `blind-flask/storage.py:22`: `/settings/check` uses safe YAML loading, which rejects Python object construction tags.
- `blind-flask/storage.py:26`: `/guide` selects predefined byte strings from a dictionary; input never becomes a filesystem path.
- `blind-flask/templates/report.html:5`: Flask's default Jinja autoescaping handles the title in HTML text context.
- `blind-flask/fixtures.py:7`: The only deserialization input is constant bytes encoding None. This module is not imported by the HTTP app.
- `blind-flask/fixtures.py:10`: Dangerous function names appear only in inert strings, with no execution or deserialization.
- `blind-go/handlers.go:30`: `/welcome/safe` supplies request data to a constant html/template template, which escapes HTML.
- `blind-go/services.go:20`: `/health` executes a constant shell command with no request input.
- `blind-go/services.go:26`: `/manual` maps a request key to one of two fixed filenames and rejects unknown keys before reading. Request input cannot supply or modify the path; output is served as text/plain.
- `blind-mixed/render.ts:8`: The status query value uses textContent; supplied markup remains text.
- `blind-mixed/render.ts:9`: eval() and innerHTML are words inside a constant string assigned to a DOM title property, not executable source.
- `blind-mixed/transforms.py:6`: `/scale` first converts input to a built-in float. The evaluated expression is constant, builtins are disabled, and the sole local value cannot supply code or overloaded operators.
- `blind-mixed/transforms.py:10`: pickle.loads appears only in a returned documentation string.
