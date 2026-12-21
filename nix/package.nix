{
  lib,
  stdenv,
  darwin,
  fetchPnpmDeps,
  fetchzip,
  pnpmConfigHook,
  pnpm_10,
  nodejs_22,
  electron_44,
  makeWrapper,
  copyDesktopItems,
  makeDesktopItem,
}:

let
  # electron-builder converts build/icon.png to the Mac bundle's .icns with
  # this JavaScript and WebAssembly toolset, fetched instead of downloaded.
  iconsToolset = fetchzip {
    url = "https://github.com/electron-userland/electron-builder-binaries/releases/download/icons@1.2.3/icons-bundle.tar.gz";
    hash = "sha256-onqiTAO2NU+obW43RdqUOyR45PqqRFelOborKng0TCs=";
  };
in
stdenv.mkDerivation (finalAttrs: {
  pname = "conduit-desktop";
  version = (lib.importJSON ../package.json).version;
  src = ../.;

  strictDeps = true;

  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs) pname version src;
    pnpm = pnpm_10;
    fetcherVersion = 4;
    hash = "sha256-FIj+x5UYNZuf0tFSkG28LSrDNA0ruS2G5VYNxFbi2fQ=";
  };

  nativeBuildInputs = [
    nodejs_22
    pnpm_10
    pnpmConfigHook
    makeWrapper
  ]
  ++ lib.optionals stdenv.hostPlatform.isLinux [ copyDesktopItems ]
  ++ lib.optionals stdenv.hostPlatform.isDarwin [ darwin.autoSignDarwinBinariesHook ];

  env = {
    ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
  }
  // lib.optionalAttrs stdenv.hostPlatform.isDarwin {
    ELECTRON_BUILDER_ICONS_TOOLSET_DIR = iconsToolset;
  };

  postPatch =
    lib.optionalString stdenv.hostPlatform.isLinux ''
      substituteInPlace src/main/tray.ts src/main/studio/index.ts \
        --replace-fail "process.resourcesPath" "'$out/share/conduit-desktop/resources'"
    ''
    + lib.optionalString stdenv.hostPlatform.isDarwin ''
      substituteInPlace scripts/mac-executable-uuid.mjs \
        --replace-fail "    adHocSign(executable, id)" "    // Signed after install: the Nix build sandbox has no codesign."
    '';

  buildPhase = ''
    runHook preBuild

    pnpm build

    # Pack the built app the way releases do, from the Electron nixpkgs
    # provides instead of a download. Compiling build/Conduit.icon needs
    # Xcode 26's actool, absent from Nix builds, so the Mac bundle uses the
    # PNG icon instead. There are no native modules to rebuild, and
    # @electron/rebuild fetches electronjs.org on import.
    cp -r ${electron_44.dist} "$HOME/.electron-dist"
    chmod -R u+w "$HOME/.electron-dist"
    pnpm exec electron-builder --dir --publish never \
      -c.electronDist="$HOME/.electron-dist" \
      -c.electronVersion=${electron_44.version} \
      -c.npmRebuild=false \
      ${lib.optionalString stdenv.hostPlatform.isDarwin "-c.mac.identity=null -c.mac.icon=build/icon.png"}

    runHook postBuild
  '';

  desktopItems = lib.optionals stdenv.hostPlatform.isLinux [
    (makeDesktopItem {
      name = "dev.conduit";
      desktopName = "Conduit";
      comment = "Connect to Hermes Agent";
      exec = "conduit-desktop %U";
      icon = "dev.conduit";
      terminal = false;
      categories = [ "Utility" ];
      startupWMClass = "dev.conduit";
      mimeTypes = [ "x-scheme-handler/conduit" ];
    })
  ];

  installPhase = ''
    runHook preInstall

    ${lib.optionalString stdenv.hostPlatform.isLinux ''
      mkdir -p $out/share/conduit-desktop $out/bin
      cp -r release/linux*-unpacked/resources $out/share/conduit-desktop/
      install -Dm644 build/icon.png $out/share/icons/hicolor/512x512/apps/dev.conduit.png
      makeWrapper ${lib.getExe electron_44} $out/bin/conduit-desktop \
        --inherit-argv0 \
        --set CHROME_DESKTOP dev.conduit.desktop \
        --set ELECTRON_FORCE_IS_PACKAGED 1 \
        --add-flags $out/share/conduit-desktop/resources/app.asar \
        --add-flags "''${NIXOS_OZONE_WL:+''${WAYLAND_DISPLAY:+--ozone-platform-hint=auto --enable-features=WaylandWindowDecorations --enable-wayland-ime=true --wayland-text-input-version=3}}"
    ''}
    ${lib.optionalString stdenv.hostPlatform.isDarwin ''
      mkdir -p $out/Applications $out/bin
      cp -r release/mac*/Conduit.app $out/Applications/Conduit.app
      makeWrapper $out/Applications/Conduit.app/Contents/MacOS/Conduit $out/bin/conduit-desktop
    ''}

    runHook postInstall
  '';

  meta = {
    description = "Mac, Windows and Linux desktop client for Hermes Agent";
    homepage = "https://github.com/kaishi00/hermes-conduit-desktop";
    changelog = "https://github.com/kaishi00/hermes-conduit-desktop/releases/tag/v${finalAttrs.version}";
    license = lib.licenses.mit;
    platforms = [
      "x86_64-linux"
      "aarch64-linux"
      "aarch64-darwin"
    ];
    mainProgram = "conduit-desktop";
  };
})
