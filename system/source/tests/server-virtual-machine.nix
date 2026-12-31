{ nixpkgs, home-manager }:
let
  pkgs = nixpkgs.legacyPackages.x86_64-linux;

  sourceDirectory = ../.;
in
pkgs.testers.runNixOSTest {
  name = "server-virtual-machine";

  node.pkgsReadOnly = false;

  nodes.machine = {
    imports = [
      ../modules/system-common.nix
      ../modules/system-server.nix
      home-manager.nixosModules.home-manager
      {
        networking.hostName = "server";
        home-manager.users.hursh = ../modules/home-common.nix;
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
    machine.succeed("test -x ${sourceDirectory}/scripts/setup-authentication.ts")
    machine.succeed("bun ${sourceDirectory}/scripts/setup-authentication.ts --help")
    machine.succeed("su - hursh -c 'command -v setup-authentication'")
    machine.succeed("su - hursh -c 'setup-authentication --help'")

    for path in [
        ".bashrc",
        ".gitconfig",
        ".blerc",
        ".config/oh-my-posh/oh-my-posh.toml",
        ".agents/skills",
    ]:
        machine.succeed(f"test -e /home/hursh/{path}")

    machine.fail("command -v gnome-shell")
    machine.fail("command -v vivaldi")
    machine.fail("command -v nvim")
    machine.fail("command -v opencode")
    machine.fail("command -v 1password")
  '';
}
