# provision

Machine setup for Ubuntu desktops and servers.

## Bootstrap

```bash
curl -fsSL https://raw.githubusercontent.com/hurshb50/provision/main/bootstrap.sh | bash -s -- desktop
```

Profiles: `desktop`, `server`.
The script installs prerequisites and mise, then bootstraps the profile.

See [usage](documentation/usage.md), [development](documentation/development.md), [terminal style](documentation/terminal-style.md), and [ideas](documentation/ideas.md).
