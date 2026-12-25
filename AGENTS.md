# Project Build And Release Rules

These rules are mandatory for this repository.

## Normal development

- Do not package unless the user explicitly says `打包`.
- After code changes, build `dist`, verify it, and sync its contents to the local Photoshop test installation.
- The test installation directory must be named `XiaoLiangRH-<current package version>`.
- The workspace root is `E:\插件开发` (moved from the old Desktop path); the Photoshop Plug-ins root stays `D:\PS27.0\Adobe Photoshop 2026\Plug-ins`, so version `2.4.8` maps to `D:\PS27.0\Adobe Photoshop 2026\Plug-ins\XiaoLiangRH-2.4.8`.
- Keep exactly one `XiaoLiangRH-*` folder inside Plug-ins: retire older version folders to `D:\PS27.0\Adobe Photoshop 2026\.XiaoLiangRH-sync-backups` instead of leaving them to load as duplicates.
- A normal build must not modify any folder under `E:\插件开发\小梁RH公版`.

## Packaging

- Package only after the user explicitly says `打包`.
- Every packaging operation automatically increments the patch version by one, unless the user explicitly requests a different version.
- Update all version metadata consistently before packaging.
- Produce only the required EXE, ZIP, CCX, and instruction TXT files in the new version folder.
- Never overwrite or modify an older public release folder when creating a new version.
- After packaging and verification, sync the built plugin to the Photoshop installation directory named with the new current version.
