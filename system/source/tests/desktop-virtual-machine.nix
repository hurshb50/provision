{ nixpkgs, home-manager }:
let
  pkgs = nixpkgs.legacyPackages.x86_64-linux;
in
pkgs.testers.runNixOSTest {
  name = "desktop-virtual-machine";

  node.pkgsReadOnly = false;

  nodes.machine = {
    imports = [
      ../modules/system-common.nix
      ../modules/system-desktop.nix
      home-manager.nixosModules.home-manager
      {
        networking.hostName = "desktop";
        home-manager.users.hursh = ../modules/home-desktop.nix;
      }
    ];

    virtualisation.memorySize = 2048;
  };

  testScript = ''
    start_all()

    machine.wait_for_unit("multi-user.target")
    machine.wait_for_unit("docker.service")
    machine.wait_for_unit("home-manager-hursh.service")
    machine.wait_for_unit("NetworkManager.service")
    machine.succeed("systemctl is-enabled bluetooth.service")

    t.assertEqual(machine.succeed("hostname").strip(), "desktop")
    machine.succeed("id hursh")
    t.assertIn("docker", machine.succeed("id -nG hursh").split())
    t.assertIn("video", machine.succeed("id -nG hursh").split())
    t.assertIn("render", machine.succeed("id -nG hursh").split())
    machine.succeed("su - hursh -c 'command -v setup-authentication'")

    for command in [
        "1password",
        "brightnessctl",
        "bun",
        "fuzzel",
        "ghostty",
        "git",
        "Hyprland",
        "hypridle",
        "hyprlock",
        "hyprpaper",
        "hyprscreenshot",
        "hyprsunset",
        "jq",
        "kooha",
        "mako",
        "makoctl",
        "nm-connection-editor",
        "op",
        "overskride",
        "playerctl",
        "pwvucontrol",
        "swayosd-client",
        "thunar",
        "vivaldi",
        "waybar",
        "wdisplays",
        "wl-copy",
    ]:
        machine.succeed(f"command -v {command}")

    for command in [
        "nvim",
        "opencode",
    ]:
        machine.succeed(f"su - hursh -c 'command -v {command}'")

    machine.succeed("test -e /home/hursh/.config/systemd/user/hyprpolkitagent.service")
    machine.succeed("test -e /etc/systemd/system/display-manager.service")
    machine.succeed("test -s /etc/greetd/regreet.toml")
    machine.succeed("systemctl is-enabled greetd.service")
    machine.fail("command -v gnome-shell")
    machine.fail("command -v grim")
    machine.fail("command -v slurp")
    machine.fail("command -v hydrapaper")
    machine.fail("command -v blueman-manager")
    machine.fail("command -v swaync")
    machine.fail("command -v pavucontrol")
    machine.fail("command -v sddm")
    machine.fail("command -v hyprshutdown")
    machine.fail("command -v cliphist")
    machine.fail("test -e /run/current-system/sw/share/applications/nixos-manual.desktop")

    for path in [
        "/etc/vivaldi/policies/managed/extensions.json",
        "/etc/vivaldi/policies/managed/policies.json",
    ]:
        machine.succeed(f"test -s {path}")

    machine.succeed("grep -q RestoreOnStartup /etc/vivaldi/policies/managed/policies.json")
    machine.succeed("grep -q VivaldiVPNEnabled /etc/vivaldi/policies/managed/policies.json")
    machine.succeed("grep -q ExtensionInstallForcelist /etc/vivaldi/policies/managed/extensions.json")
    machine.succeed("grep -q vivaldi-bin /etc/1password/custom_allowed_browsers")
    machine.succeed(
        "grep -q '\"show_full_url\": true' /home/hursh/.config/vivaldi/Default/Preferences"
    )
    machine.succeed(
        "grep -q '\"in_tab\": true' /home/hursh/.config/vivaldi/Default/Preferences"
    )
    machine.succeed(
        "grep -q '\"homepage\": \"about:blank\"' /home/hursh/.config/vivaldi/Default/Preferences"
    )
    machine.succeed(
        "grep -q '\"colorBg\": \"#282828\"' /home/hursh/.config/vivaldi/Default/Preferences"
    )

    for query in [
        "Comic Code Ligatures",
        "Nunito",
        "Symbols Nerd Font",
        "Ubuntu Sans",
    ]:
        output = machine.succeed(f'fc-match "{query}"')
        t.assertIn(query, output)

    for path in [
        ".agents/skills",
        ".bashrc",
        ".blerc",
        ".config/fuzzel/fuzzel.ini",
        ".config/ghostty/config",
        ".config/gtk-3.0/settings.ini",
        ".config/hypr/hypridle.conf",
        ".config/hypr/hyprland.lua",
        ".config/hypr/hyprlock.conf",
        ".config/hypr/hyprpaper.conf",
        ".config/hypr/hyprsunset.conf",
        ".config/mako/config",
        ".config/nvim/init.lua",
        ".config/nvim/lua/config/keymaps.lua",
        ".config/nvim/lua/config/lsp.lua",
        ".config/nvim/lua/config/options.lua",
        ".config/nvim/lua/config/plugins.lua",
        ".config/oh-my-posh/oh-my-posh.toml",
        ".config/opencode/AGENTS.md",
        ".config/waybar/config.json",
        ".config/waybar/style.css",
        ".gitconfig",
        ".local/bin/waybar-primary",
        ".local/share/applications/com.mitchellh.ghostty.desktop",
        ".local/share/applications/com.onepassword.OnePassword.desktop",
        ".local/share/applications/com.saivert.pwvucontrol.desktop",
        ".local/share/applications/io.github.kaii_lb.Overskride.desktop",
        ".local/share/applications/io.github.seadve.Kooha.desktop",
        ".local/share/applications/nm-connection-editor.desktop",
        ".local/share/applications/nvim.desktop",
        ".local/share/applications/restart.desktop",
        ".local/share/applications/shutdown.desktop",
        ".local/share/applications/thunar-bulk-rename.desktop",
        ".local/share/applications/thunar-settings.desktop",
        ".local/share/applications/thunar.desktop",
        ".local/share/applications/vivaldi-stable.desktop",
        ".local/share/backgrounds/horizontal-wallpaper.jpeg",
        ".local/share/backgrounds/vertical-wallpaper.jpeg",
        ".ssh/config",
        "downloads",
        "pictures",
        "pictures/screenshots",
        "videos",
    ]:
        machine.succeed(f"test -e /home/hursh/{path}")

    machine.succeed("grep -q 'XDG_DOWNLOAD_DIR=\"/home/hursh/downloads\"' /home/hursh/.config/user-dirs.dirs")
    machine.succeed("grep -q 'XDG_PICTURES_DIR=\"/home/hursh/pictures\"' /home/hursh/.config/user-dirs.dirs")
    machine.succeed("grep -q 'XDG_VIDEOS_DIR=\"/home/hursh/videos\"' /home/hursh/.config/user-dirs.dirs")
    machine.succeed("grep -q 'XDG_SCREENSHOTS_DIR=\"/home/hursh/pictures/screenshots\"' /home/hursh/.config/user-dirs.dirs")

    for path in [
        "Desktop",
        "Documents",
        "Downloads",
        "Music",
        "Pictures",
        "Projects",
        "Public",
        "Templates",
        "Videos",
    ]:
        machine.fail(f"test -e /home/hursh/{path}")

    machine.succeed(
        "grep -q Yaru-sage-dark /home/hursh/.config/gtk-3.0/settings.ini"
    )
    machine.succeed("grep -q Nunito /home/hursh/.config/gtk-3.0/settings.ini")
    machine.succeed("grep -q '^icons-enabled=no' /home/hursh/.config/fuzzel/fuzzel.ini")
    machine.succeed("grep -q '^sort-result=no' /home/hursh/.config/fuzzel/fuzzel.ini")
    machine.succeed("grep -q hyprpaper /home/hursh/.config/hypr/hyprland.lua")
    machine.succeed("grep -q hypridle /home/hursh/.config/hypr/hyprland.lua")
    machine.succeed("grep -q hyprscreenshot /home/hursh/.config/hypr/hyprland.lua")
    machine.succeed("grep -q kooha /home/hursh/.config/hypr/hyprland.lua")
    machine.succeed("grep -q hyprlock /home/hursh/.config/hypr/hypridle.conf")
    machine.succeed("grep -q mako /home/hursh/.config/hypr/hyprland.lua")
    machine.fail("grep -q mpris /home/hursh/.config/waybar/config.json")
    machine.succeed("grep -q battery /home/hursh/.config/waybar/config.json")
    machine.fail("grep -q 'CPU' /home/hursh/.config/waybar/config.json")
    machine.fail("grep -q 'RAM' /home/hursh/.config/waybar/config.json")
    machine.fail("grep -q idle_inhibitor /home/hursh/.config/waybar/config.json")
    machine.fail("grep -q bandwidthDownBits /home/hursh/.config/waybar/config.json")
    machine.fail("grep -q network /home/hursh/.config/waybar/config.json")
    machine.fail("grep -q bluetooth /home/hursh/.config/waybar/config.json")
    machine.fail("grep -q pulseaudio /home/hursh/.config/waybar/config.json")
    machine.succeed("test -x /home/hursh/.local/bin/waybar-primary")
    machine.succeed(
        "grep -q '^Exec=systemctl reboot' /home/hursh/.local/share/applications/restart.desktop"
    )
    machine.succeed(
        "grep -q '^Exec=systemctl poweroff' /home/hursh/.local/share/applications/shutdown.desktop"
    )
    machine.succeed(
        "grep -q Hidden=true /home/hursh/.local/share/applications/thunar-bulk-rename.desktop"
    )
    machine.succeed(
        "grep -q Hidden=true /home/hursh/.local/share/applications/thunar-settings.desktop"
    )

    for entry in [
        ("com.mitchellh.ghostty.desktop", "Terminal"),
        ("com.onepassword.OnePassword.desktop", "Passwords"),
        ("com.saivert.pwvucontrol.desktop", "Sound"),
        ("io.github.kaii_lb.Overskride.desktop", "Bluetooth"),
        ("io.github.seadve.Kooha.desktop", "Recorder"),
        ("nm-connection-editor.desktop", "Network"),
        ("nvim.desktop", "Editor"),
        ("restart.desktop", "Restart"),
        ("shutdown.desktop", "Shut down"),
        ("thunar.desktop", "Files"),
        ("vivaldi-stable.desktop", "Browser"),
    ]:
        path, name = entry
        machine.succeed(
            f"grep -q '^Name={name}' /home/hursh/.local/share/applications/{path}"
        )

    t.assertEqual(machine.succeed("stat -c %a /home/hursh/.ssh").strip(), "700")
    t.assertIn(
        "/home/hursh/.1password/agent.sock",
        machine.succeed("su - hursh -c 'echo $SSH_AUTH_SOCK'"),
    )
    machine.succeed("test -s /home/hursh/.config/dconf/user")
  '';
}
