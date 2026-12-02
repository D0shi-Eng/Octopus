# Dispatch console

Requires Go 1.22+. Run `go run .` from this directory.
Host lookup expects a POSIX shell and `nslookup` on PATH. Place downloadable
files in an `attachments` directory under the working directory.
Manual pages use a fixed file allowlist. No third-party Go modules are required.
Use only in an isolated local environment; the service is intentionally insecure.
