# 🤝 贡献指南（Contributing to AKariShelf）

感谢你对 AKariShelf 的关注！在提交代码或文档改进前，请先阅读以下约定。

## 🧰 开发环境要求

- Node.js **22+**
- npm **10+**
- 若需运行端到端浏览器测试：Playwright WebKit（`npx playwright install webkit`）
- 若需本地打包 iOS 原生工程：macOS + Xcode 26.0+ + SwiftPM

## 🛠️ 本地开发流程

```bash
git clone https://github.com/Akalin10/AKariShelf.git
cd AKariShelf
npm ci
npm run dev
```

## ✅ 提交前必须通过的检查

> [!NOTE]
> 所有 PR 都会经过 CI 门禁验证，请在本地先运行以下检查。

```bash
npm run lint        # 静态安全扫描、调试残留检查与版本号一致性校验
npm run typecheck   # TypeScript 严格类型检查
npm run build       # 生产构建
npm test            # Playwright WebKit 全套端到端测试（自动起停本地开发服）
```

## 📐 代码与文档原则

1. **保持本地优先与隐私边界**：不要引入任何远程埋点、广告、遥测或默认外发用户数据的逻辑。
2. **保护用户数据兼容性**：禁止破坏性修改 IndexedDB 数据库名（`akarishelf`）、ObjectStore 结构或既有设置键名（`akarishelf-settings-v1`、`akarishelf:settings:v2`）。
3. **测试可独立运行**：新增或修改测试脚本必须使用合成或公版测试数据，禁止提交受版权保护的小说文件、个人路径、API 密钥或签名证书。
4. **遵循安全清洗规则**：涉及 EPUB/TXT 解析或翻译 DOM 还原的代码，必须经过 `DOMPurify` 清洗或纯文本节点操作，禁止引入未消毒的 HTML 注入路径。

## 🔀 提交 Pull Request

- 标题清晰描述改动目标（如 `fix(reader): preserve anchor after font resize`）。
- 若涉及 UI 交互改动，请附上验证测试结果或真实截图。
- 请填写 `.github/PULL_REQUEST_TEMPLATE.md` 中的检查清单。
