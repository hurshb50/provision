-- Hyprland configuration for hursh.
-- Reload after edits with: hyprctl reload

local mainMod = "SUPER"
local terminal = "ghostty"
local browser = "vivaldi-stable"
local fileManager = "thunar"
local menu = "fuzzel"

-- Monitors: let Hyprland auto-place one or two displays.
-- Add named monitor rules later for exact positions.
hl.monitor({
    output = "",
    mode = "preferred",
    position = "auto",
    scale = "auto",
})

hl.env("XCURSOR_THEME", "Yaru")
hl.env("XCURSOR_SIZE", "24")
hl.env("NIXOS_OZONE_WL", "1")
hl.env("XDG_DOWNLOAD_DIR", "/home/hursh/downloads")
hl.env("XDG_PICTURES_DIR", "/home/hursh/pictures")
hl.env("XDG_SCREENSHOTS_DIR", "/home/hursh/pictures/screenshots")
hl.env("XDG_VIDEOS_DIR", "/home/hursh/videos")

hl.on("hyprland.start", function()
    hl.exec_cmd("/home/hursh/.local/bin/waybar-primary")
    hl.exec_cmd("mako")
    hl.exec_cmd("hyprpaper")
    hl.exec_cmd("systemctl --user start hyprpolkitagent")
    hl.exec_cmd("swayosd-server")
    hl.exec_cmd("hypridle")
    hl.exec_cmd("hyprsunset")
    hl.exec_cmd("1password --silent")
end)

hl.config({
    general = {
        gaps_in = 5,
        gaps_out = 10,
        border_size = 2,
        col = {
            active_border = { colors = { "rgba(a9b665ee)", "rgba(89b482ee)" }, angle = 45 },
            inactive_border = "rgba(3c383699)",
        },
        resize_on_border = true,
        layout = "dwindle",
    },
    decoration = {
        rounding = 8,
        active_opacity = 1.0,
        inactive_opacity = 1.0,
        shadow = {
            enabled = true,
            range = 10,
            render_power = 3,
            color = 0xee1a1a1a,
        },
        blur = {
            enabled = false,
        },
    },
    animations = {
        enabled = true,
    },
    input = {
        kb_layout = "us",
        kb_options = "caps:swapescape",
        follow_mouse = 0,
        sensitivity = 0,
        touchpad = {
            natural_scroll = true,
            tap_to_click = true,
            disable_while_typing = true,
        },
    },
    misc = {
        force_default_wallpaper = 0,
        disable_hyprland_logo = true,
    },
})

hl.curve("easeOutQuint", {
    type = "bezier",
    points = { { 0.23, 1 }, { 0.32, 1 } },
})
hl.animation({ leaf = "windows", enabled = true, speed = 4, bezier = "easeOutQuint" })
hl.animation({ leaf = "fade", enabled = true, speed = 4, bezier = "easeOutQuint" })
hl.animation({ leaf = "workspaces", enabled = true, speed = 4, bezier = "easeOutQuint" })

-- Core applications.
hl.bind(mainMod .. " + RETURN", hl.dsp.exec_cmd(terminal))
hl.bind(mainMod .. " + R", hl.dsp.exec_cmd(menu))
hl.bind(mainMod .. " + E", hl.dsp.exec_cmd(fileManager))
hl.bind(mainMod .. " + B", hl.dsp.exec_cmd(browser))

-- Windows.
hl.bind(mainMod .. " + Q", hl.dsp.window.close())
hl.bind(mainMod .. " + F", hl.dsp.window.fullscreen())
hl.bind(mainMod .. " + SPACE", hl.dsp.window.float({ action = "toggle" }))
hl.bind(mainMod .. " + P", hl.dsp.window.pseudo())
hl.bind(mainMod .. " + J", hl.dsp.layout("togglesplit"))

-- Session tools.
hl.bind(mainMod .. " + L", hl.dsp.exec_cmd("hyprlock"))
hl.bind(mainMod .. " + N", hl.dsp.exec_cmd("makoctl dismiss --all"))

-- Move focus with SUPER + arrows.
hl.bind(mainMod .. " + left", hl.dsp.focus({ direction = "left" }))
hl.bind(mainMod .. " + right", hl.dsp.focus({ direction = "right" }))
hl.bind(mainMod .. " + up", hl.dsp.focus({ direction = "up" }))
hl.bind(mainMod .. " + down", hl.dsp.focus({ direction = "down" }))

-- Resize with SUPER + CTRL + arrows.
hl.bind(
    mainMod .. " + CTRL + left",
    hl.dsp.window.resize({ x = -40, y = 0, relative = true }),
    { repeating = true }
)
hl.bind(
    mainMod .. " + CTRL + right",
    hl.dsp.window.resize({ x = 40, y = 0, relative = true }),
    { repeating = true }
)
hl.bind(
    mainMod .. " + CTRL + up",
    hl.dsp.window.resize({ x = 0, y = -40, relative = true }),
    { repeating = true }
)
hl.bind(
    mainMod .. " + CTRL + down",
    hl.dsp.window.resize({ x = 0, y = 40, relative = true }),
    { repeating = true }
)

-- Workspaces 1-10.
for i = 1, 10 do
    local key = i % 10
    hl.bind(mainMod .. " + " .. key, hl.dsp.focus({ workspace = i }))
    hl.bind(mainMod .. " + SHIFT + " .. key, hl.dsp.window.move({ workspace = i }))
end

hl.bind(mainMod .. " + mouse_down", hl.dsp.focus({ workspace = "e+1" }))
hl.bind(mainMod .. " + mouse_up", hl.dsp.focus({ workspace = "e-1" }))

-- Move and resize with SUPER + mouse drag.
hl.bind(mainMod .. " + mouse:272", hl.dsp.window.drag(), { mouse = true })
hl.bind(mainMod .. " + mouse:273", hl.dsp.window.resize(), { mouse = true })

-- Screenshots and screen recording.
hl.bind(mainMod .. " + S", hl.dsp.exec_cmd("hyprscreenshot --notify"))
hl.bind(mainMod .. " + SHIFT + S", hl.dsp.exec_cmd("hyprscreenshot --all --notify"))
hl.bind("Print", hl.dsp.exec_cmd("hyprscreenshot --notify"))
hl.bind("SHIFT + Print", hl.dsp.exec_cmd("hyprscreenshot --all --notify"))
hl.bind(mainMod .. " + SHIFT + R", hl.dsp.exec_cmd("kooha"))

-- Sound and brightness.
hl.bind(
    "XF86AudioRaiseVolume",
    hl.dsp.exec_cmd("swayosd-client --output-volume raise"),
    { locked = true, repeating = true }
)
hl.bind(
    "XF86AudioLowerVolume",
    hl.dsp.exec_cmd("swayosd-client --output-volume lower"),
    { locked = true, repeating = true }
)
hl.bind(
    "XF86AudioMute",
    hl.dsp.exec_cmd("swayosd-client --output-volume mute-toggle"),
    { locked = true, repeating = true }
)
hl.bind(
    "XF86MonBrightnessUp",
    hl.dsp.exec_cmd("swayosd-client --brightness raise"),
    { locked = true, repeating = true }
)
hl.bind(
    "XF86MonBrightnessDown",
    hl.dsp.exec_cmd("swayosd-client --brightness lower"),
    { locked = true, repeating = true }
)

-- Media keys.
hl.bind("XF86AudioNext", hl.dsp.exec_cmd("playerctl next"), { locked = true })
hl.bind("XF86AudioPause", hl.dsp.exec_cmd("playerctl play-pause"), { locked = true })
hl.bind("XF86AudioPlay", hl.dsp.exec_cmd("playerctl play-pause"), { locked = true })
hl.bind("XF86AudioPrev", hl.dsp.exec_cmd("playerctl previous"), { locked = true })
