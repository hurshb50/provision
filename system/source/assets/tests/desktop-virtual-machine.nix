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

    t.assertEqual(machine.succeed("hostname").strip(), "desktop")
    machine.succeed("id hursh")
    t.assertIn("docker", machine.succeed("id -nG hursh").split())
    machine.succeed("su - hursh -c 'command -v setup-authentication'")

    for command in [
        "1password",
        "bun",
        "ghostty",
        "git",
        "gnome-shell",
        "hydrapaper",
        "op",
        "vivaldi",
        "zeditor",
    ]:
        machine.succeed(f"command -v {command}")

    machine.fail("test -e /run/current-system/sw/share/applications/org.gnome.Console.desktop")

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
        ".config/ghostty/config",
        ".config/oh-my-posh/oh-my-posh.toml",
        ".config/zed/AGENTS.md",
        ".config/zed/keymap.json",
        ".config/zed/settings.json",
        ".gitconfig",
        ".local/share/backgrounds/horizontal-wallpaper.jpeg",
        ".ssh/config",
    ]:
        machine.succeed(f"test -e /home/hursh/{path}")

    t.assertEqual(machine.succeed("stat -c %a /home/hursh/.ssh").strip(), "700")
    t.assertIn(
        "/home/hursh/.1password/agent.sock",
        machine.succeed("su - hursh -c 'echo $SSH_AUTH_SOCK'"),
    )
    machine.succeed("test -s /home/hursh/.config/dconf/user")

    for extension in [
        "dash-to-dock@micxgx.gmail.com",
        "ding@rastersoft.com",
    ]:
        machine.succeed(f"test -d /run/current-system/sw/share/gnome-shell/extensions/{extension}")
  '';
}
