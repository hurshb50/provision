{ nixpkgs, home-manager }:
let
  pkgs = nixpkgs.legacyPackages.x86_64-linux;

  username = "hursh";
  hostName = "desktop";
  profile = "desktop";

  inputs = {
    inherit nixpkgs home-manager;
  };
in
pkgs.testers.runNixOSTest {
  name = "desktop-vm";

  node.pkgsReadOnly = false;

  node.specialArgs = {
    inherit
      inputs
      profile
      hostName
      username
      ;
  };

  nodes.machine = {
    imports = [
      ../../nixos/common.nix
      ../../nixos/desktop.nix
      home-manager.nixosModules.home-manager
      {
        home-manager = {
          useGlobalPkgs = true;
          useUserPackages = true;
          extraSpecialArgs = {
            inherit
              inputs
              profile
              hostName
              username
              ;
          };
          users.${username} = ../../home/desktop.nix;
        };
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

    for command in [
        "1password",
        "brave",
        "bun",
        "git",
        "gnome-shell",
        "hydrapaper",
        "op",
        "zeditor",
    ]:
        machine.succeed(f"command -v {command}")

    for path in [
        "/etc/brave/policies/managed/mise.json",
        "/etc/brave/policies/managed/mise-extensions.json",
    ]:
        machine.succeed(f"test -s {path}")

    machine.succeed("grep -q RestoreOnStartup /etc/brave/policies/managed/mise.json")
    machine.succeed("grep -q ExtensionInstallForcelist /etc/brave/policies/managed/mise-extensions.json")
    machine.succeed(
        "grep -q '\"vertical_tabs_enabled\": true' /home/hursh/.config/BraveSoftware/Brave-Browser/Default/Preferences"
    )
    machine.succeed(
        "grep -q '\"pinned_to_tabstrip\": false' /home/hursh/.config/BraveSoftware/Brave-Browser/Default/Preferences"
    )

    for query in [
        "Comic Code Ligatures",
        "Symbols Nerd Font",
        "Ubuntu Sans",
    ]:
        output = machine.succeed(f'fc-match "{query}"')
        t.assertIn(query, output)

    for path in [
        ".agents/skills",
        ".bashrc",
        ".blerc",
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
