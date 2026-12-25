# 小梁RH

## 本地验证、打包和部署

构建、打包和同步安装是三个独立动作。旧的开发流程中“构建后同步”仅适用于用户明确要求部署的场合。普通修复、构建或覆盖发布包都不代表允许改动 Photoshop 安装目录。

- 离线回归：`node --test "scripts/*.test.cjs"`，源码检查：`node scripts/pluginSelfCheck.cjs`。
- 构建并检查 dist：`npm run build:dev`（含 source map）或 `npm run build:prod`（不含 source map）。两者都不部署。
- 只有明确要求打包时才执行 `npm run release`。新版本按项目规则先更新版本号，脚本会检查 package.json 与 dist/manifest.json 一致。同版本默认拒绝覆盖；仅在明确授权覆盖当前版本时使用 `npm run release -- --replace`。先在隔离目录中准备并核验 EXE、ZIP、CCX，再替换同版本目录，旧版保留在项目的 `.xlrh-release-backups` 下。普通版 `release:plain` 也遵循相同的防覆盖规则。
- 仅在用户明确要求安装或同步时，先核实测试安装路径和生产构建，再单独运行 `npm run sync:ps`。原有目录应先备份再处理，其他版本或目录不随构建自动清理。
