# Clean code

These are general review principles for the languages Octopus actually detected in the current project. They are not a standard for every language or every system.

- Name the responsibility of a function in one sentence. If you cannot, the function is doing more than one job.
- Keep a change small enough to read as a diff. Do not restyle unrelated lines.
- Do not hide a failure. Return or record the error the caller can see.
- Do not copy a secret, token, or connection string into source, logs, or chat.
- Prefer the existing project pattern over a new framework.
- A hardening suggestion is not a vulnerability. Say which one it is.
- Language-specific rules come only from the catalog agents selected for the detected stack. If an agent did not run, do not invent its rules.
