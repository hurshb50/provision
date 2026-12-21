#!/usr/bin/env bash

set -euo pipefail

REPOSITORY_URL="${PROVISION_REPOSITORY_URL:-https://github.com/hurshb50/provision.git}"
DOTFILES_DIRECTORY="${HOME}/.dotfiles"

function usage() {
    cat <<'EOF'
Usage: bootstrap.sh <desktop|server>

Bootstrap a fresh Ubuntu machine with a provision profile.

Arguments:
  desktop  Provision a desktop machine.
  server   Provision a server machine.

Options:
  -h, --help  Show this help.
EOF
}

function ui_init() {
    local fd
    local locale

    UI_ANSI=(0 0 0)
    UI_COLOR=(0 0 0)
    UI_UNICODE=(0 0 0)
    locale="${LC_ALL:-${LC_CTYPE:-${LANG-}}}"

    for fd in 1 2; do
        if [[ -t "$fd" ]] && [[ "${TERM-}" != "dumb" ]]; then
            UI_ANSI[fd]=1

            if [[ -z "${NO_COLOR-}" ]]; then
                UI_COLOR[fd]=1
            fi

            if [[ "${TERM-}" != "linux" ]]; then
                if [[ -z "$locale" || "$locale" == *[Uu][Tt][Ff]* ]]; then
                    UI_UNICODE[fd]=1
                fi
            fi
        fi
    done
}

function ui_ansi_enabled() {
    local fd="$1"

    [[ "${UI_ANSI[$fd]:-0}" == "1" ]]
}

function ui_color_enabled() {
    local fd="$1"

    [[ "${UI_COLOR[$fd]:-0}" == "1" ]]
}

function ui_unicode_enabled() {
    local fd="$1"

    [[ "${UI_UNICODE[$fd]:-0}" == "1" ]]
}

function ui_style() {
    local fd="$1"
    local code="$2"
    local text="$3"

    if ui_ansi_enabled "$fd"; then
        printf '\033[%sm%s\033[0m' "$code" "$text"
    else
        printf '%s' "$text"
    fi
}

function ui_tone() {
    local fd="$1"
    local color="$2"
    local text="$3"

    if ui_color_enabled "$fd"; then
        ui_style "$fd" "$color" "$text"
    else
        printf '%s' "$text"
    fi
}

function ui_marker() {
    local fd="$1"
    local text="$2"

    if ui_color_enabled "$fd"; then
        ui_style "$fd" 33 "$text"
    else
        printf '%s' "$text"
    fi
}

function ui_glyph() {
    local fd="$1"
    local name="$2"
    local glyph

    if ui_unicode_enabled "$fd"; then
        case "$name" in
            bullet) glyph="•" ;;
            fail) glyph="×" ;;
            pass) glyph="✓" ;;
            rule) glyph="────" ;;
            warn) glyph="*" ;;
        esac
    else
        case "$name" in
            bullet) glyph="-" ;;
            fail) glyph="x" ;;
            pass) glyph="+" ;;
            rule) glyph="----" ;;
            warn) glyph="*" ;;
        esac
    fi

    case "$name" in
        fail)
            if ui_color_enabled "$fd"; then
                ui_style "$fd" 31 "$glyph"
                return 0
            fi
            ;;
        pass)
            if ui_color_enabled "$fd"; then
                ui_style "$fd" 32 "$glyph"
                return 0
            fi
            ;;
        rule)
            if ui_ansi_enabled "$fd"; then
                ui_style "$fd" 2 "$glyph"
                return 0
            fi
            ;;
        warn)
            if ui_color_enabled "$fd"; then
                ui_style "$fd" 33 "$glyph"
                return 0
            fi
            ;;
    esac

    printf '%s' "$glyph"
}

function ui_list_item() {
    local fd="$1"
    local index="$2"
    local text="$3"
    local marker

    marker="$(ui_marker "$fd" "${index}.")"
    printf '  %s %s\n' "$marker" "$text" >&"$fd"
}

function ui_code_block() {
    local fd="$1"
    local index="$2"
    shift 2
    local fence
    local line

    fence="$(ui_style "$fd" 2 '```')"
    printf '  %s %s\n' "$(ui_marker "$fd" "${index}.")" "$fence" >&"$fd"

    for line in "$@"; do
        printf '     %s\n' "$(ui_tone "$fd" 34 "$line")" >&"$fd"
    done

    printf '     %s\n' "$fence" >&"$fd"
}

function ui_title() {
    local text="$1"

    if ui_color_enabled 1; then
        ui_style 1 "1;32" "$text"
    else
        ui_style 1 1 "$text"
    fi
    printf '\n'
}

function ui_section() {
    local fd="$1"
    local title="$2"
    local tone="${3:-32}"
    local heading
    local rule

    if ui_color_enabled "$fd"; then
        heading="$(ui_style "$fd" "1;${tone}" "$title")"
    else
        heading="$(ui_style "$fd" 1 "$title")"
    fi
    rule="$(ui_glyph "$fd" rule)"

    printf '%s %s\n\n' "$heading" "$rule" >&"$fd"
}

function print_error() {
    local profile="$1"
    local glyph
    local message

    glyph="$(ui_glyph 2 fail)"
    if ui_color_enabled 2; then
        message="$(ui_style 2 "1;31" "Unknown profile: \`${profile}\`")"
    else
        message="$(ui_style 2 1 "Unknown profile: \`${profile}\`")"
    fi
    ui_section 2 "Error" 31
    printf '  %s %s\n' "$glyph" "$message" >&2
    printf '    %s\n' "$(ui_style 2 2 "Choose \`desktop\` or \`server\`.")" >&2
    printf '\n' >&2
    ui_section 2 "Next steps"
    ui_list_item 2 1 "$(ui_tone 2 34 "\`./bootstrap.sh desktop\`")"
    exit 1
}

function install_prerequisites() {
    if command -v git >/dev/null 2>&1 && command -v curl >/dev/null 2>&1; then
        return
    fi

    sudo apt-get update
    sudo apt-get install -y --no-install-recommends ca-certificates curl git tar
}

function install_mise() {
    export PATH="${HOME}/.local/bin:${PATH}"

    if command -v mise >/dev/null 2>&1; then
        return
    fi

    curl -fsSL https://mise.run | sh
    export PATH="${HOME}/.local/bin:${PATH}"
}

function print_next_steps() {
    local profile="$1"

    printf '\n'
    ui_section 1 "Next steps"

    if [[ "$profile" == "desktop" ]]; then
        ui_list_item 1 1 "Sign in to 1Password."
        ui_list_item 1 2 "Enable system authentication in Settings -> Security."
        ui_list_item 1 3 "Enable CLI integration and the SSH agent."
        ui_code_block 1 4 \
            'export PATH="$HOME/.local/bin:$PATH"' \
            'cd ~/.dotfiles' \
            'mise run setup-authentication' \
            'mise run doctor'
        ui_list_item 1 5 "Reboot the machine."
    else
        ui_code_block 1 1 \
            'eval $(op account add --signin)' \
            'op vault list'
        ui_code_block 1 2 \
            'export PATH="$HOME/.local/bin:$PATH"' \
            'cd ~/.dotfiles' \
            'mise run setup-authentication' \
            'mise run doctor'
        ui_list_item 1 3 "Reboot the machine."
    fi
}

function main() {
    local profile="${1:-}"

    ui_init

    if [[ "$profile" == "-h" || "$profile" == "--help" ]]; then
        usage
        return
    fi

    if [[ "$profile" != "desktop" && "$profile" != "server" ]]; then
        print_error "${profile:-missing}"
    fi

    printf '\n'
    ui_title "Bootstrap"
    printf '\n'
    install_prerequisites
    install_mise

    mise -E "$profile" bootstrap \
        --from "$REPOSITORY_URL" \
        --from-dir "$DOTFILES_DIRECTORY" \
        --force-dotfiles \
        --save-env \
        --yes

    print_next_steps "$profile"
}

main "$@"
