<div align="center">

<img src="docs/screenshots/logo-rounded.svg" alt="AKariShelf Icon" width="112" height="112" />

# AKariShelf

为沉浸式小说阅读而设计。

由 [@Akalin10](https://github.com/Akalin10) 创建与维护。

![iOS](https://img.shields.io/badge/iOS-15%2B-1c1c1e?style=flat-square&logo=apple)
![EPUB](https://img.shields.io/badge/Format-EPUB-0a84ff?style=flat-square)
![TXT](https://img.shields.io/badge/Format-TXT-34c759?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6?style=flat-square&logo=typescript&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-6e7681?style=flat-square)

[![GitHub Release](https://img.shields.io/github/v/release/Akalin10/AKariShelf?style=flat-square&label=Release&sort=semver)](https://github.com/Akalin10/AKariShelf/releases/latest)
[![CI](https://github.com/Akalin10/AKariShelf/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Akalin10/AKariShelf/actions/workflows/ci.yml)

<br />

<a href="https://github.com/Akalin10/AKariShelf/releases/latest">
  <img src="https://img.shields.io/badge/Download%20for%20iOS-Releases-1f2328?style=for-the-badge&logo=apple&logoColor=white" alt="Download for iOS" height="40" />
</a>

<br />

[iOS 安装教程](docs/INSTALL.md) · [常见问题](docs/FAQ.md) · [更新日志](CHANGELOG.md) · [隐私政策](PRIVACY.md) · [问题反馈](https://github.com/Akalin10/AKariShelf/issues)

[✨ 功能](#features) · [📸 截图](#screenshots) · [🚀 快速开始](#quick-start) · [💬 FAQ](#faq)

</div>

---

简洁、流畅、注重阅读体验的个人电子书阅读器。  
完全在本地运行，零账号、零遥测，所有书籍、阅读进度与译文缓存只属于你自己的设备。

---

<a name="features"></a>

## ✨ 核心功能

### 📚 本地阅读

本地优先、零遥测。支持导入本地 **EPUB** 与 **TXT**（自动识别 UTF-8 / UTF-16 / GB18030 编码并智能分章），书籍原文件、章节缓存与进度锚点全量保存在设备本地 IndexedDB。

### 📖 沉浸式阅读

- **仿真分页模式**：独立隔离渲染原书字体、段落、图片与脚注跳转，支持横向跟手滑动与 WebGL 曲面卷页动画（无 GPU 或开启「减少动态效果」时自动平滑降级）。
- **连续滚动模式**：多章节无缝衔接同一滚动容器，支持精确锚点定位，字号/行距调整不丢页。

### 🎨 个性化主题

提供跟随系统 / 浅色 / 深色外观与 6 套精选阅读配色预设，支持字号、精确行距与页边距自定义。

### 🌐 AI 智能翻译与术语表

- 支持任意 OpenAI 兼容接口（默认预填 DeepSeek，强制远程接口 HTTPS），支持「原文 / 双语 / 译文」随时切换。
- 按当前阅读位置优先翻译并永久缓存本地，支持自定义专有名词术语表（可导入 CSV / JSON / TXT）。

### 📊 阅读时长统计

仅在前台可见阅读时计时，书架卡片与全局统计以分级色阶呈现阅读投入。

---

<a name="screenshots"></a>

## 📸 界面展示

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/shelf.png" alt="AKariShelf 书架与首次使用指引" width="240" /><br />
      <sub><b>📚 书架与阅读时长</b></sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/reader.png" alt="AKariShelf 沉浸阅读与排版面板" width="240" /><br />
      <sub><b>📖 原书排版与 AA 设置</b></sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/curl.png" alt="AKariShelf 曲面卷页效果" width="240" /><br />
      <sub><b>📄 手势曲面卷页</b></sub>
    </td>
  </tr>
</table>

---

<a name="quick-start"></a>

## 🚀 快速开始（普通用户）

### 📦 1. 下载与安装 iOS 版

1. 前往 [**GitHub Releases**](https://github.com/Akalin10/AKariShelf/releases/latest) 下载最新的 `AKariShelf-vX.Y.Z-unsigned.ipa`（以及对应的 `SHA256SUMS.txt`）。
2. 由于未内置付费开发者签名证书，请按照 [**iOS 安装与更新教程**](docs/INSTALL.md) 使用 **AltStore Classic**、**SideStore** 或 **Sideloadly** 在本机签名安装到 iPhone / iPad（支持 iOS 15+）。
3. 首次打开后，点击书架右上角 **`+`** 或引导卡片中的 **「导入第一本书」**，即可从「文件」App 选择 `.epub` 或 `.txt` 开始阅读。

### 🌐 2. 配置 AI 翻译（可选）

> [!TIP]
> 纯阅读原文无需任何网络或配置。

如需使用双语 / 译文功能：

1. 在书架底部切换至 **「设置」 → 「翻译设置」**。
2. 填写您的 OpenAI 兼容 **API 地址**（例如 `https://api.deepseek.com`）、**模型名称** 与 **API 密钥**。
3. 点击 **「测试连接」** 验证可用后，在阅读页底部切换 **「双语」** 或 **「译文」** 即可自动按阅读位置翻译。

---

<a name="faq"></a>

## 💬 常见问题（精选）

- **免费 Apple ID 7 天续签会丢书吗？** 不会，请勿卸载旧版，直接使用同一 Apple ID 刷新或覆盖安装新版即可保留全部书籍与进度。
- **为什么提示需要 HTTPS？** 为保护您的 API 密钥不被明文传输泄漏，远程接口强制要求 `https://`（仅本机 `localhost` 允许 HTTP）。
- 更多问题请查阅 [**完整 FAQ**](docs/FAQ.md)。

---

## 🔒 隐私、安全与开源协议

- **隐私承诺**：零统计、零广告、零后台服务器，详见 [PRIVACY.md](PRIVACY.md)。
- **安全反馈**：如发现漏洞请勿公开 Issue，请参阅 [SECURITY.md](SECURITY.md)。
- **许可证**：源代码采用 [**MIT License**](LICENSE) 开源；应用图标与粉色女仆角色美术素材的版权归原权利人所有，不纳入开源再分发授权，详见 [NOTICE](NOTICE)。

---

<details>
<summary><b>🛠️ 开发与构建 · 本地开发与测试</b></summary>

### 🧰 环境要求
- Node.js **22+**，npm **10+**
- 端到端测试：Playwright WebKit（`npx playwright install webkit`）
- iOS 原生编译：macOS + [Xcode 26.0+](https://capacitorjs.com/docs/v8/getting-started/environment-setup)

### ⌨️ 常用命令

```bash
git clone https://github.com/Akalin10/AKariShelf.git
cd AKariShelf
npm ci

npm run dev        # 本地开发服务器 (http://localhost:5173)
npm run lint       # 静态安全扫描与版本号一致性校验
npm run typecheck  # TypeScript 类型检查
npm run build      # 生产构建静态资源到 dist/
npm test           # 运行 Playwright WebKit 端到端测试套件
npm run ios:sync   # 构建 Web 资源并同步到 Capacitor iOS 工程
```

更多说明见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [发布与回滚规范](docs/RELEASING.md)。

</details>

---

<div align="center">

[🤝 参与贡献](CONTRIBUTING.md) · [📄 MIT 协议](LICENSE) · [🏷️ 更新日志](CHANGELOG.md)

</div>
