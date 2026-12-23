{ pkgs, ... }:
{
  environment.systemPackages = with pkgs; [
    brave
  ];

  environment.etc = {
    "brave/policies/managed/mise.json".source =
      ../../provisioning/policies/common/brave/policies.json;
    "brave/policies/managed/mise-extensions.json".source =
      ../../provisioning/policies/desktop/brave/extensions.json;
  };
}
