#!/usr/bin/env bash

set -euo pipefail

readonly DEFAULT_REFERENCE="op://Personal/GitHub/token"
readonly DEFAULT_VAULT="Personal"
readonly KEY_TITLE="provision-personal"
readonly PROFILES="desktop, server"

profile=""
reference=""
vault=""

print_usage() {
    cat <<'EOF'
Usage: setup-authentication.sh <desktop|server> [op-reference]

Set up GitHub and the shared SSH key using 1Password.

Arguments:
  desktop|server  Active machine profile.
  op-reference    1Password token reference; GITHUB_TOKEN_REFERENCE overrides it.

Environment:
  GITHUB_TOKEN_REFERENCE  Override the GitHub token reference.
  SSH_KEY_VAULT           Vault for the SSH key item (default: Personal).

Options:
  -h, --help  Show this help.
EOF
}

die() {
    printf 'Error: %s\n' "$1" >&2
    exit 1
}

require_commands() {
    local missing=()
    local command_name=""

    for command_name in op gh ssh-add; do
        if ! command -v "$command_name" >/dev/null 2>&1; then
            missing+=("$command_name")
        fi
    done

    if [[ ${#missing[@]} -gt 0 ]]; then
        printf 'Error: Missing required commands: %s\n' "${missing[*]}" >&2
        printf 'Install the missing tools and ensure they are on your PATH.\n' >&2
        exit 1
    fi
}

print_signed_out() {
    local active_profile="$1"

    printf '1Password: not signed in\n'

    if [[ "$active_profile" == "desktop" ]]; then
        cat <<'EOF'
Open 1Password and sign in.
Enable system authentication in Settings -> Security.
In Settings -> Developer, enable CLI integration and SSH agent.
Confirm `op vault list` shows your vaults.
Then rerun: setup-authentication.sh desktop
EOF
        return 0
    fi

    cat <<'EOF'
Add a 1Password account and sign in:
  eval $(op account add --signin)
  op vault list
Then rerun: setup-authentication.sh server
EOF
}

resolve_reference() {
    local argument_reference="$1"

    if [[ -n "${GITHUB_TOKEN_REFERENCE:-}" ]]; then
        reference="$GITHUB_TOKEN_REFERENCE"
    elif [[ -n "$argument_reference" ]]; then
        reference="$argument_reference"
    else
        reference="$DEFAULT_REFERENCE"
    fi

    if [[ "$reference" != op://* ]]; then
        die "GitHub token reference must start with op://."
    fi
}

sign_in_github() {
    local token=""

    if ! token="$(op read "$reference")"; then
        printf 'Error: Could not read secret from 1Password.\n' >&2
        printf 'Reference: %s\n' "$reference" >&2
        exit 1
    fi

    if [[ -z "$token" ]]; then
        printf 'Error: 1Password returned an empty secret.\n' >&2
        printf 'Reference: %s\n' "$reference" >&2
        exit 1
    fi

    if ! printf '%s\n' "$token" | gh auth login --with-token >/dev/null; then
        unset token
        die "GitHub sign-in failed."
    fi
    unset token

    if ! gh auth setup-git >/dev/null; then
        die "GitHub git configuration failed."
    fi

    local status_output=""
    if ! status_output="$(gh auth status 2>&1)"; then
        printf 'Error: GitHub authentication verification failed.\n' >&2
        if [[ -n "$status_output" ]]; then
            printf '%s\n' "$status_output" >&2
        else
            printf 'Run gh auth status to inspect.\n' >&2
        fi
        exit 1
    fi

    printf 'GitHub: signed in\n'
    printf 'Git signing: configured\n'
}

ensure_ssh_key() {
    if op item get "$KEY_TITLE" --vault "$vault" >/dev/null 2>&1; then
        printf 'SSH key: using %s in %s\n' "$KEY_TITLE" "$vault"
        return 0
    fi

    if ! op item create --category "SSH Key" --title "$KEY_TITLE" --vault "$vault" --ssh-generate-key ed25519 >/dev/null; then
        die "Could not create SSH key item in 1Password."
    fi

    printf 'SSH key: created %s in %s\n' "$KEY_TITLE" "$vault"
    printf 'Add the public key to target hosts.\n'
}

warn_no_keys() {
    printf 'Warning: No keys loaded; ensure %s is in the %s vault.\n' "$KEY_TITLE" "$vault" >&2
}

check_agent() {
    local socket="${HOME}/.1password/agent.sock"

    if [[ ! -S "$socket" ]]; then
        printf 'Warning: 1Password SSH agent socket not available: %s\n' "$socket" >&2
        printf 'Enable the SSH agent in 1Password settings.\n' >&2
        return 0
    fi

    printf 'SSH agent: running\n'

    local output=""
    local status=0
    output="$(SSH_AUTH_SOCK="$socket" ssh-add -l 2>&1)" || status=$?

    if [[ "$status" -eq 0 ]]; then
        local count=""
        count="$(printf '%s\n' "$output" | awk 'NF { total++ } END { print total + 0 }')"

        if [[ "$count" -eq 0 ]]; then
            warn_no_keys
        elif [[ "$count" -eq 1 ]]; then
            printf 'SSH keys: 1 loaded\n'
        else
            printf 'SSH keys: %s loaded\n' "$count"
        fi
        return 0
    fi

    if [[ "$status" -eq 1 ]]; then
        warn_no_keys
        return 0
    fi

    local detail=""
    detail="$(printf '%s\n' "$output" | sed '/^[[:space:]]*$/d')"
    if [[ -n "$detail" ]]; then
        printf 'Warning: SSH key check failed: %s\n' "$detail" >&2
    else
        printf 'Warning: SSH key check failed; run ssh-add -l to inspect.\n' >&2
    fi
    return 0
}

main() {
    local argument=""
    for argument in "$@"; do
        case "$argument" in
            -h|--help)
                print_usage
                return 0
                ;;
        esac
    done

    if [[ $# -lt 1 ]]; then
        printf 'Error: Missing profile.\n' >&2
        printf 'Expected one of: %s.\n' "$PROFILES" >&2
        print_usage >&2
        exit 1
    fi

    profile="$1"
    if [[ "$profile" != "desktop" && "$profile" != "server" ]]; then
        printf 'Error: Unknown profile: %s\n' "$profile" >&2
        printf 'Expected one of: %s.\n' "$PROFILES" >&2
        print_usage >&2
        exit 1
    fi

    shift
    if [[ $# -gt 1 ]]; then
        printf 'Error: Unexpected arguments: %s\n' "$*" >&2
        print_usage >&2
        exit 1
    fi

    local argument_reference="${1:-}"
    vault="${SSH_KEY_VAULT:-$DEFAULT_VAULT}"

    require_commands

    if ! op vault list >/dev/null 2>&1; then
        print_signed_out "$profile"
        exit 1
    fi
    printf '1Password: signed in\n'

    resolve_reference "$argument_reference"
    sign_in_github

    if [[ "$profile" == "desktop" ]]; then
        ensure_ssh_key
        check_agent
    fi
}

main "$@"
