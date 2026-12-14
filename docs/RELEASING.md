# 🚢 版本发布、分支管理与回滚规范

## 🔀 1. 双仓库与单向发布模型

- **私有开发仓库（`Akalin10/akarishelf-ios`）**：承担日常开发、特性实验、内部回归测试与规划文档沉淀。
- **公开发行仓库（`Akalin10/AKariShelf`）**：仅承载通过安全审计、隐私检查和自动化测试门禁的正式代码与发行产物，不继承私有开发分支的未审计提交历史。

从私有仓库导出经过校验的公开发行快照：

```bash
npm run lint
npm run typecheck
npm run build
npm test
npm run public:export -- ../AKariShelf
```

## 🏷️ 2. 语义化版本规范（SemVer）

| 版本类型 | Tag 格式 | 发行渠道 | 说明 |
| --- | --- | --- | --- |
| **Stable 正式版** | `vX.Y.Z`（如 `v1.0.0`） | GitHub Release（Latest） | 经过完整测试门禁与模拟器启动验证 |
| **Beta 预发布版** | `vX.Y.Z-beta.N` / `vX.Y.Z-rc.N` | GitHub Pre-release | 功能预览与兼容性测试，明确标记为 Pre-release |
| **Dev 开发版** | `akarishelf-ios` `main` | 仅内部使用 | 不对外直接分发 |

升级版本号（同步 `package.json` 与 Xcode `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION`）：

```bash
npm run version:bump -- 1.0.0 --build 19
```

## ⚙️ 3. 自动发布流水线（`.github/workflows/release.yml`）

推送符合 `v*` 模式的标签（或手动触发 `workflow_dispatch`）后，流水线按以下顺序执行：
1. **质量门禁 Job**：运行 `npm run lint`、`npm run typecheck`、`npm run build`、`npm audit --audit-level=high` 与 Playwright WebKit 全套端到端测试。任一步骤失败立即中止，不生成任何 Release。
2. **iOS & Web 产物构建 Job**：在 `macos-15` 环境执行 `npm run ios:sync`，编译 Release 版无签名真机 IPA（`AKariShelf-<tag>-unsigned.ipa`）和 Debug 版模拟器 App，拉起 iPhone 模拟器运行真实启动校验并截取启动截图，同时打包静态 Web 产物 `AKariShelf-<tag>-web.zip` 与校验文件 `SHA256SUMS.txt`。
3. **自动生成 Release**：汇总变更日志、产物校验值与安装说明，自动识别 tag 中是否包含 `-`（如 `-beta` / `-rc`）标记 `prerelease`。

## ↩️ 4. 发布失败处理与回滚机制

- **发布阶段失败**：由于质量门禁与构建均在创建 Release 之前完成，任意测试或构建失败都不会污染公开 Releases 页面。修复问题后推进新版本或重新打 tag 即可。
- **已发布版本发现严重缺陷时的回滚**：
  1. 立即通过 GitHub UI 或 CLI 将问题 Release 标记为 Pre-release 或撤回（若涉及安全漏洞）：
     ```bash
     gh release edit vX.Y.Z --prerelease
     ```
  2. 在 `CHANGELOG.md` 与 Release Notes 中明确标注回退建议。
  3. 从上一个已验证稳定的 Stable Tag（如 `v1.0.0`）检出修复分支或重新将旧版设为 Latest，并发布修复补丁版本 `vX.Y.(Z+1)`。
