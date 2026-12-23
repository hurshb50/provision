{ nixpkgs, home-manager }:
let
  pkgs = nixpkgs.legacyPackages.x86_64-linux;

  username = "hursh";
  hostName = "server";
  profile = "server";

  inputs = {
    inherit nixpkgs home-manager;
  };

  provisioningScripts = ../../provisioning/source/scripts;
in
pkgs.testers.runNixOSTest {
  name = "server-vm";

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
      ../../nixos/server.nix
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
          users.${username} = ../../home/common.nix;
        };
      }
    ];
  };

  testScript = ''
    start_all()

    machine.wait_for_unit("multi-user.target")
    machine.wait_for_unit("docker.service")
    machine.wait_for_unit("home-manager-hursh.service")

    t.assertEqual(machine.succeed("hostname").strip(), "server")
    machine.succeed("id hursh")
    t.assertIn("docker", machine.succeed("id -nG hursh").split())
    machine.succeed("git --version")
    machine.succeed("op --version")
    machine.succeed("bun --version")
    machine.succeed("test -x ${provisioningScripts}/setup-authentication.ts")
    machine.succeed("bun ${provisioningScripts}/setup-authentication.ts --help")

    for path in [
        ".bashrc",
        ".gitconfig",
        ".blerc",
        ".config/oh-my-posh/oh-my-posh.toml",
        ".agents/skills",
    ]:
        machine.succeed(f"test -e /home/hursh/{path}")

    machine.fail("command -v gnome-shell")
    machine.fail("command -v brave")
    machine.fail("command -v zeditor")
    machine.fail("command -v 1password")
  '';
}
