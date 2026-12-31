#!/usr/bin/env bash
set -euo pipefail

INSTALLER_FLAKE="git+https://github.com/hurshb50/provision?dir=system#install"
SCRIPT_URL="https://github.com/hurshb50/provision/raw/main/install.sh"

usage() {
    echo "Usage: install.sh <desktop|server>"
}

if [ "$#" -eq 1 ] && { [ "$1" = "-h" ] || [ "$1" = "--help" ]; }; then
    usage
    exit 0
fi

if [ "$#" -ne 1 ] || { [ "$1" != "desktop" ] && [ "$1" != "server" ]; }; then
    usage >&2
    exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
    echo "Run as root:" >&2
    echo "curl -fsSL $SCRIPT_URL | sudo bash -s -- $1" >&2
    exit 1
fi

if ! [ -r /dev/tty ]; then
    echo "This installer requires an interactive terminal." >&2
    exit 1
fi

export NIX_CONFIG="experimental-features = nix-command flakes"

exec nix run "$INSTALLER_FLAKE" -- "$1" < /dev/tty
