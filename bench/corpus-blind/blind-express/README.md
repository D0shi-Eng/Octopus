# Helpdesk export

Requires Node 20+ and npm. Run `npm install`, then `npm start`.
The in-memory ticket database resets on restart. Log search expects a POSIX
host and `/var/log/helpdesk.log`. Routes are defined in `routes.js`.
`fixtures.js` contains documentation examples and is not imported by the app.
Use only in an isolated local environment; the service is intentionally insecure.
