# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately with GitHub's private vulnerability reporting: open the repository's **Security** tab and choose
**Report a vulnerability**. That creates a private advisory that only the maintainers and you can see.

Include what you found, how to reproduce it (the request or input, the configuration, the version or commit), and what
an attacker could do with it. Please give us a reasonable time to fix the problem before you publish details.

If private vulnerability reporting is not available on your copy of the repository, ask the maintainers for a private
channel through a public issue that contains no details about the problem.

## Scope

How the application is built to resist attacks, and what it deliberately does not do, is described in
[docs/security-model.md](docs/security-model.md). Settings that matter for a safe deployment are in
[docs/configuration.md](docs/configuration.md).
